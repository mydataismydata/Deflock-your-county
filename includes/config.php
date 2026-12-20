<?php
/**
 * Settings for one installation: addresses, the form secret, meeting dates and
 * social links. Edit it once after uploading to the server.
 *
 * Anything that names a county, a state, a statute or an elected body lives in
 * place.php instead. Nothing here or there is stored in a database.
 */

declare(strict_types=1);

// Everything that names a county, a state or an elected body lives in
// place.php. Fork the site to another county by rewriting that file alone.
require_once __DIR__ . '/place.php';

if (!function_exists('site_path')) {
    /** An absolute path, with a relative one taken from the site root. */
    function site_path(string $path): string
    {
        return str_starts_with($path, '/') ? $path : dirname(__DIR__) . '/' . $path;
    }
}

// ---------------------------------------------------------------- identity --

// Absolute URL of the live site, no trailing slash. Used for canonical tags.
const SITE_URL = 'https://example.org';

// ----------------------------------------------------------------- contact --

// Where the contact form delivers. One address.
const CONTACT_TO = 'hello@example.org';

// The envelope sender. This MUST be a mailbox on the domain the site runs on.
// Ionos rejects or spam-folders mail claiming to come from an outside domain.
const CONTACT_FROM      = 'website@example.org';
const CONTACT_FROM_NAME = SITE_NAME . ' website';

// Prefix on the subject line of every delivered message.
const CONTACT_SUBJECT_PREFIX = '[deflock-sjc]';

// A phone number for the group, printed on the contact page and nowhere else.
// Leave both empty to drop the block.
//
// The two have to agree. The first is what a reader sees, the second is what
// the link dials, in the format a phone expects. Same pair as the seats in
// place.php.
const CONTACT_PHONE     = '(904) 960-0104';
const CONTACT_PHONE_TEL = '+19049600104';

// ------------------------------------------------------------ form defense --

// Random string, at least 32 characters. Generate a fresh one per install:
//   php -r "echo bin2hex(random_bytes(32));"
// The form refuses to send while this is left at the shipped value.
//
// A DEFLOCK_FORM_SECRET environment variable wins over the value below, which
// keeps the secret out of the repository on any host that can set one. Ionos
// shared hosting cannot, so edit the string here for that deployment.
define('FORM_SECRET', getenv('DEFLOCK_FORM_SECRET') ?: 'CHANGE-ME-BEFORE-GOING-LIVE');

// A submission faster than this many seconds is treated as a bot. Nobody
// types a name, an address and twenty characters in less.
const FORM_MIN_SECONDS = 8;

// A form token older than this many seconds is expired. The same window is how
// long a token lifted off the page stays worth replaying, so keep it short.
const FORM_MAX_SECONDS = 3600;

// Require the POST to carry the headers a browser puts on a form it submits
// from this site's own pages. A scripted POST carries none of them, and most
// contact-form spam is a scripted POST.
//
// Set this to false if the host strips both Sec-Fetch-Site and Origin, which
// would otherwise turn every real submission away. Send yourself a test
// message through the live form after changing it.
const FORM_REQUIRE_BROWSER_HEADERS = true;

// -------------------------------------------------------- candidate survey --

// Where the candidate survey keeps its invites, its answers and the key that
// signs an admin's sign-in. It is the one directory the site writes to.
//
// The survey creates it on first use, with an .htaccess that refuses web
// access, and every file it writes there begins with a line of PHP that
// answers 404 and stops. So it is safe inside the web root. A folder beside
// the web root is safer still, if the host lets PHP reach one.
//
// A deploy must never replace or delete this directory. The bundle does not
// contain it, and the rsync line in the README skips it.
//
// A relative path is taken from the site root. The environment variable wins,
// so a development machine can keep its test data somewhere else.
define('SURVEY_DATA_DIR', site_path(getenv('DEFLOCK_SURVEY_DATA_DIR') ?: 'data'));

// The accounts that can sign in to /survey-admin. tools/survey-admin.php
// writes this file and git ignores it, because the repository is public.
// Upload it with the rest of includes/.
define('SURVEY_ADMINS_FILE', site_path(getenv('DEFLOCK_SURVEY_ADMINS_FILE') ?: 'includes/survey-admins.php'));

// How long a sign-in to /survey-admin lasts before it asks again.
const SURVEY_SESSION_HOURS = 12;

// --------------------------------------------------------------- channels --

// Social and chat links. Delete any line you do not use; the templates skip
// empty values rather than printing a dead link.
const CHANNELS = [
    'Mastodon' => '',
    'Bluesky'  => '',
    'Reddit'   => '',
    'Signal'   => '',
    'Discord'  => '',
];

// --------------------------------------------------------------- meetings --

// Upcoming meetings, soonest first. Clear the array to show a standing
// "nothing scheduled" message instead.
// The county board dates as the county's 2027 meeting schedule listed them on
// 20 December 2026. The board holds no regular meeting on the first Tuesday of
// January or of July. Top these up when the list runs short. Add our own meetings here when we hold any.
const MEETINGS = [
    ['when' => 'Jan 19, 2027', 'what' => 'Board of County Commissioners', 'where' => COUNTY_MEETING_PLACE, 'note' => '9:00 am'],
    ['when' => 'Feb 2, 2027',  'what' => 'Board of County Commissioners', 'where' => COUNTY_MEETING_PLACE, 'note' => '9:00 am'],
    ['when' => 'Feb 16, 2027', 'what' => 'Board of County Commissioners', 'where' => COUNTY_MEETING_PLACE, 'note' => '9:00 am'],
    ['when' => 'Mar 2, 2027',  'what' => 'Board of County Commissioners', 'where' => COUNTY_MEETING_PLACE, 'note' => '9:00 am'],
    ['when' => 'Mar 16, 2027', 'what' => 'Board of County Commissioners', 'where' => COUNTY_MEETING_PLACE, 'note' => '9:00 am'],
    ['when' => 'Apr 6, 2027',  'what' => 'Board of County Commissioners', 'where' => COUNTY_MEETING_PLACE, 'note' => '9:00 am'],
    ['when' => 'Apr 20, 2027', 'what' => 'Board of County Commissioners', 'where' => COUNTY_MEETING_PLACE, 'note' => '9:00 am'],
    ['when' => 'May 4, 2027',  'what' => 'Board of County Commissioners', 'where' => COUNTY_MEETING_PLACE, 'note' => '9:00 am'],
    ['when' => 'May 18, 2027', 'what' => 'Board of County Commissioners', 'where' => COUNTY_MEETING_PLACE, 'note' => '9:00 am'],
    ['when' => 'Jun 1, 2027',  'what' => 'Board of County Commissioners', 'where' => COUNTY_MEETING_PLACE, 'note' => '9:00 am'],
    ['when' => 'Jun 15, 2027', 'what' => 'Board of County Commissioners', 'where' => COUNTY_MEETING_PLACE, 'note' => '9:00 am'],
];

// ---------------------------------------------------------------- helpers --

if (!function_exists('asset')) {
    /**
     * A site-root path with the file's modification time on the end.
     *
     * The stylesheet and the script are cached for a week by .htaccess, so
     * without this a returning visitor keeps the old CSS for seven days after
     * a deploy and sees new markup in an old skin. The stamp changes when the
     * file does, and not otherwise.
     */
    function asset(string $path): string
    {
        $file  = dirname(__DIR__) . $path;
        $stamp = is_file($file) ? filemtime($file) : false;

        return $stamp === false ? $path : $path . '?v=' . $stamp;
    }
}

if (!function_exists('e')) {
    /** Escape a string for safe output inside HTML. */
    function e(?string $value): string
    {
        return htmlspecialchars((string) $value, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
    }
}

// -------------------------------------------------------- response headers --

// Sent from PHP because .htaccess cannot be relied on to send them. The block
// in .htaccess sits inside <IfModule mod_headers.c>, and a host without that
// module skips the whole block without saying so. Ionos shared hosting is such
// a host, which left the live site with no policy at all.
//
// These are the only copy. .htaccess keeps one header, nosniff, and scopes it
// to the static files, which Apache serves without PHP ever running. It cannot
// keep the rest: "Header always set" appends to the response PHP has already
// built rather than replacing it, so every header would arrive twice.
//
// The site loads nothing from any other domain and uses no inline style or
// script, so the policy can stay this tight. Relax it only if you add an
// embed, a font service or an analytics tag.
//
// Referrer-Policy is same-origin rather than no-referrer on purpose. Outside
// sites receive nothing under either one. no-referrer additionally makes the
// browser send "Origin: null" on the contact form's own POST, and the form
// reads Origin to recognise itself on browsers too old for Sec-Fetch-Site.
const SECURITY_HEADERS = [
    'X-Content-Type-Options'  => 'nosniff',
    'X-Frame-Options'         => 'DENY',
    'Referrer-Policy'         => 'same-origin',
    'Permissions-Policy'      => 'geolocation=(), microphone=(), camera=(), payment=()',
    'Content-Security-Policy' => "default-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'; img-src 'self' data:; style-src 'self'; script-src 'self'; font-src 'self'; connect-src 'self'",
];

if (!function_exists('send_security_headers')) {
    /**
     * Put the security headers on this response.
     *
     * Every page requires this file before it prints anything, so one call
     * here covers the pages, the 404 and the contact form's redirect alike.
     */
    function send_security_headers(): void
    {
        if (PHP_SAPI === 'cli' || headers_sent()) {
            return;
        }

        foreach (SECURITY_HEADERS as $name => $value) {
            header($name . ': ' . $value, true);
        }
    }
}

send_security_headers();

