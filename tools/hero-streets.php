<?php
/**
 * Builds the street map behind the home page's headline. Command line only.
 *
 *   php tools/hero-streets.php              fetch the streets from OpenStreetMap
 *   php tools/hero-streets.php saved.json   use an Overpass response saved earlier
 *
 * The frame comes from HERO_MAP_FRAME in includes/place.php: the latitude and
 * longitude of its centre and its width in kilometres. It is 1440 by 900
 * pixels, the shape of a laptop screen. The page covers the screen with it the
 * way object-fit: cover covers a box, keeping the right edge in view. A wider
 * screen loses some of the top and bottom, and a phone sees only the right of
 * it. Put the densest streets right of centre: the left sits under the text,
 * and the page draws fewer streets there.
 *
 * The result is written to the file HERO_MAP_FILE names. It holds one entry
 * per street, separated by commas. An entry is a class letter, then each point
 * as two zig-zag varints of quarter pixels: x then y, each the change from the
 * point before, five bits to a character of the URL-safe base64 alphabet.
 * Class A is a main road, B a collector, C a residential street and D an
 * alley. The one entry of class J lists the junctions where a main road meets
 * another street. assets/js/street-map.js reads it.
 *
 * Street data (c) OpenStreetMap contributors, under the Open Database Licence.
 * The page prints that credit in the corner of the map, and it has to stay.
 */

declare(strict_types=1);

if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}

require dirname(__DIR__) . '/includes/place.php';

const FRAME_W  = 1440;
const FRAME_H  = 900;
const MARGIN   = 24;    // px past the frame a street keeps, so it runs off the edge
const UNITS    = 4;     // stored units per px
const SIMPLIFY = 0.35;  // px a simplified street may stray from the surveyed one
const ABC      = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const OVERPASS = 'https://overpass-api.de/api/interpreter';

// The street classes the page draws, by OpenStreetMap highway tag.
const CLASSES = [
    'motorway' => 0, 'trunk' => 0, 'primary' => 0, 'secondary' => 0,
    'motorway_link' => 0, 'trunk_link' => 0, 'primary_link' => 0, 'secondary_link' => 0,
    'tertiary' => 1, 'tertiary_link' => 1, 'unclassified' => 1,
    'residential' => 2, 'living_street' => 2,
];
const ALLEY = 3;
const HUBS  = 9;

function fail(string $message): void
{
    fwrite(STDERR, $message . "\n");
    exit(1);
}

/** Drops the points of a line that lie within $eps of a straight run (Ramer-Douglas-Peucker). */
function simplify(array $pts, float $eps): array
{
    $n = count($pts);
    if ($n < 3) {
        return $pts;
    }
    [$ax, $ay] = $pts[0];
    [$bx, $by] = $pts[$n - 1];
    $dx = $bx - $ax;
    $dy = $by - $ay;
    $len = hypot($dx, $dy);
    $best = -1.0;
    $at = 0;
    for ($i = 1; $i < $n - 1; $i++) {
        [$px, $py] = $pts[$i];
        $d = $len > 1e-9
            ? abs($dy * ($px - $ax) - $dx * ($py - $ay)) / $len
            : hypot($px - $ax, $py - $ay);
        if ($d > $best) {
            $best = $d;
            $at = $i;
        }
    }
    if ($best <= $eps) {
        return [$pts[0], $pts[$n - 1]];
    }
    $head = simplify(array_slice($pts, 0, $at + 1), $eps);
    array_pop($head);
    return array_merge($head, simplify(array_slice($pts, $at), $eps));
}

function inFrame(array $p): bool
{
    return $p[0] >= -MARGIN && $p[0] <= FRAME_W + MARGIN
        && $p[1] >= -MARGIN && $p[1] <= FRAME_H + MARGIN;
}

/** The runs of a line that cross the frame, each keeping one point beyond its edges. */
function clip(array $pts): array
{
    $runs = [];
    $run = [];
    $n = count($pts);
    for ($i = 0; $i < $n; $i++) {
        $keep = inFrame($pts[$i])
            || ($i > 0 && inFrame($pts[$i - 1]))
            || ($i + 1 < $n && inFrame($pts[$i + 1]));
        if ($keep) {
            $run[] = $pts[$i];
        } elseif ($run) {
            $runs[] = $run;
            $run = [];
        }
    }
    if ($run) {
        $runs[] = $run;
    }
    return array_values(array_filter($runs, fn (array $r) => count($r) >= 2));
}

function varint(int $v): string
{
    $v = $v < 0 ? ~($v << 1) : ($v << 1);
    $out = '';
    while ($v >= 0x20) {
        $out .= ABC[0x20 | ($v & 0x1f)];
        $v >>= 5;
    }
    return $out . ABC[$v];
}

function entry(int $class, array $pts): string
{
    $out = ABC[$class];
    $px = 0;
    $py = 0;
    foreach ($pts as [$x, $y]) {
        $x = (int) round($x * UNITS);
        $y = (int) round($y * UNITS);
        $out .= varint($x - $px) . varint($y - $py);
        $px = $x;
        $py = $y;
    }
    return $out;
}

// ------------------------------------------------------------------ frame --

if (HERO_MAP_FILE === '') {
    fail('HERO_MAP_FILE is empty in includes/place.php, so there is no map to build.');
}
[$lat0, $lon0, $widthKm] = HERO_MAP_FRAME;

$perLon = cos(deg2rad($lat0)) * 111320.0;  // metres in a degree of longitude here
$perLat = 110574.0;                        // metres in a degree of latitude
$scale  = FRAME_W / ($widthKm * 1000.0);   // px per metre

$toFrame = fn (float $lat, float $lon): array => [
    FRAME_W / 2 + ($lon - $lon0) * $perLon * $scale,
    FRAME_H / 2 + ($lat0 - $lat) * $perLat * $scale,
];

// ---------------------------------------------------------------- streets --

if (isset($argv[1])) {
    $json = @file_get_contents($argv[1]);
    if ($json === false) {
        fail("Cannot read {$argv[1]}.");
    }
} else {
    // The frame and its margin, plus a little more so no street is cut short.
    $padM  = (MARGIN + 40) / $scale;
    $south = $lat0 - (FRAME_H / 2 / $scale + $padM) / $perLat;
    $north = $lat0 + (FRAME_H / 2 / $scale + $padM) / $perLat;
    $west  = $lon0 - (FRAME_W / 2 / $scale + $padM) / $perLon;
    $east  = $lon0 + (FRAME_W / 2 / $scale + $padM) / $perLon;
    $query = sprintf(
        '[out:json][timeout:120];way["highway"~"^(%s|service)$"](%.5f,%.5f,%.5f,%.5f);out tags geom;',
        implode('|', array_keys(CLASSES)), $south, $west, $north, $east
    );
    fwrite(STDERR, "Fetching the streets from OpenStreetMap...\n");
    $context = stream_context_create(['http' => [
        'method'  => 'POST',
        'header'  => "Content-Type: application/x-www-form-urlencoded\r\nUser-Agent: hero-streets/1.0\r\n",
        'content' => http_build_query(['data' => $query]),
        'timeout' => 180,
    ]]);
    $json = @file_get_contents(OVERPASS, false, $context);
    if ($json === false) {
        fail('The Overpass server did not answer. Try again in a minute, or save its answer to a file and pass that.');
    }
}

$data = json_decode($json, true);
if (!is_array($data) || !isset($data['elements'])) {
    fail('That is not an Overpass JSON response.');
}

$entries = [];
$degree  = [];  // how many street ends and middles meet at each point
$kinds   = [];  // which classes meet there
$counts  = [0, 0, 0, 0];

foreach ($data['elements'] as $el) {
    if (($el['type'] ?? '') !== 'way' || empty($el['geometry'])) {
        continue;
    }
    $tags = $el['tags'] ?? [];
    $highway = $tags['highway'] ?? '';
    if (isset(CLASSES[$highway])) {
        $class = CLASSES[$highway];
    } elseif ($highway === 'service' && ($tags['service'] ?? '') === 'alley') {
        $class = ALLEY;
    } else {
        continue;
    }

    $pts = array_map(fn (array $g) => $toFrame((float) $g['lat'], (float) $g['lon']), $el['geometry']);

    $last = count($pts) - 1;
    foreach ($pts as $i => [$x, $y]) {
        $key = sprintf('%.2f,%.2f', $x, $y);
        $degree[$key] = ($degree[$key] ?? 0) + ($i === 0 || $i === $last ? 1 : 2);
        $kinds[$key][$class] = true;
    }

    foreach (clip($pts) as $run) {
        $entries[] = entry($class, simplify($run, SIMPLIFY));
        $counts[$class]++;
    }
}

// A camera goes at each junction where a main road or a collector meets
// another street, inside the frame.
$hubs = [];
foreach ($degree as $key => $n) {
    if ($n < 3 || !(isset($kinds[$key][0]) || isset($kinds[$key][1]))) {
        continue;
    }
    [$x, $y] = array_map('floatval', explode(',', $key));
    if ($x >= 0 && $x <= FRAME_W && $y >= 0 && $y <= FRAME_H) {
        $hubs[] = [$x, $y];
    }
}
usort($hubs, fn (array $a, array $b) => [$a[0], $a[1]] <=> [$b[0], $b[1]]);
$entries[] = entry(HUBS, $hubs);

$out = dirname(__DIR__) . HERO_MAP_FILE;
if (!is_dir(dirname($out)) && !mkdir(dirname($out), 0755, true)) {
    fail('Cannot create ' . dirname($out) . '.');
}
$text = implode(',', $entries) . "\n";
if (file_put_contents($out, $text) === false) {
    fail("Cannot write {$out}.");
}

printf(
    "Wrote %s: %d main roads, %d collectors, %d streets, %d alleys, %d junctions, %d bytes.\n",
    HERO_MAP_FILE, $counts[0], $counts[1], $counts[2], $counts[3], count($hubs), strlen($text)
);
