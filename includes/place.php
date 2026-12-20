<?php
/**
 * Everything that names a place.
 *
 * This is the only file another county has to rewrite. No page, partial or
 * stylesheet outside it names a county, a state, a statute or an elected body.
 * Rewrite this file, edit config.php for your own mail settings, and the site
 * is about somewhere else.
 */

declare(strict_types=1);

// ----------------------------------------------------------------- naming --

// The county as it reads in a sentence: "residents of St. Johns County".
const COUNTY = 'St. Johns County';

// The short form used in the wordmark and in tight headings.
const COUNTY_SHORT = 'St. Johns';

const STATE = 'Florida';

// The postal abbreviation, for the address block at the foot of a letter.
const STATE_ABBR = 'FL';

// The seat or largest municipality. Used in the mapping and meetings copy.
const COUNTY_SEAT = 'St. Augustine';

// The two halves of the campaign name. They are concatenated into SITE_NAME,
// which the masthead prints as one word followed by the short county name.
const BRAND_HEAD = 'De';
const BRAND_TAIL = 'Flock';

const SITE_NAME    = BRAND_HEAD . BRAND_TAIL . ' ' . COUNTY_SHORT;
const SITE_TAGLINE = COUNTY . ', ' . STATE;

// The county's clock. The candidate survey prints the time each answer arrived
// in it, rather than in whatever zone the web host happens to run.
const TIMEZONE = 'America/New_York';

// --------------------------------------------------------- home page map --

// The street map behind the home page's headline, with a camera on every
// street. tools/hero-streets.php builds the file from OpenStreetMap: run it
// after changing the frame. The frame is the latitude and longitude of its
// centre and its width in kilometres. The page keeps the frame's right edge
// in view and draws fewer streets toward the left, where the text sits, so
// put the busiest streets right of centre. Set the file to an empty string
// and the hero is plain black.
const HERO_MAP_FILE  = '/assets/data/hero-streets.txt';
const HERO_MAP_FRAME = [29.9011, -81.3491, 8.4];

// Printed in the corner of the map, ahead of the OpenStreetMap credit that
// the data's licence requires.
const HERO_MAP_LABEL = 'Streets of ' . COUNTY_SEAT;

// ------------------------------------------------------------ county site --

// The county's own website. Both the label and the address get printed.
const COUNTY_SITE_LABEL = 'sjcfl.us';
const COUNTY_SITE_URL   = 'https://www.sjcfl.us';

// The board's own page, which lists every commissioner, and the page where the
// county publishes its meeting dates and agendas.
const COUNTY_BOARD_URL    = 'https://www.sjcfl.us/board-of-county-commissioners/';
const COUNTY_CALENDAR_URL = 'https://www.sjcfl.us/bcc-calendar/';

// The precinct map, which is how somebody works out which district they live
// in before they write to anybody. Set it to an empty string to drop the
// sentence that offers it. This one is a poster-sized PDF of about 9MB, and
// the page says so, because that matters on a phone.
const COUNTY_DISTRICT_MAP      = 'https://irp.cdn-website.com/ed388134/files/uploaded/0520.BCC-PCT-Poll_36x24.pdf';
const COUNTY_DISTRICT_MAP_NOTE = 'PDF, 9MB';

// Where the board sits, and the standing schedule it keeps. Both are quoted
// from the county's own Board of County Commissioners page. The rule outlives
// any particular date in MEETINGS, so it is printed alongside the list.
const COUNTY_MEETING_PLACE = 'County Auditorium, 500 San Sebastian View, ' . COUNTY_SEAT;
const COUNTY_MEETING_RULE  = 'The board meets the first and third Tuesday of each month at '
                           . '9:00 am, other than the first Tuesday of January and of July.';

// How the sheriff is addressed at the top of a letter. The sheriff runs the
// cameras and writes the policy; the board holds the contract. Elected
// countywide, so check the name after each election.
const SHERIFF_SALUTATION = 'Sheriff Hardwick';

// ---------------------------------------------------------- public records --

// How the records law is cited in a request letter.
const RECORDS_LAW     = 'Chapter 119, Florida Statutes';
const RECORDS_LAW_URL = 'https://www.flsenate.gov/Laws/Statutes';

// Two or three sentences on what the law actually grants. States differ on
// whether a requester must give a reason or live in the state, so this is
// prose rather than a set of flags.
const RECORDS_LAW_NOTE = 'Any person may inspect public records. You do not have '
    . 'to give a reason, you do not have to say who you are, and you do not have '
    . 'to be a Florida resident. An agency may charge for staff time on a large '
    . 'request, so ask for an estimate up front.';

// Above this figure the sample letter asks for an estimate first.
const RECORDS_FEE_CAP = '$25';

// ------------------------------------------------------- legal help, if any --

// A civil liberties organization that takes intake requests in this state.
// Set the url to an empty string to drop the sentence that mentions it.
const LEGAL_HELP_NAME = 'ACLU of Florida';
const LEGAL_HELP_URL  = 'https://www.aclufl.org';

// ---------------------------------------------------------- elected bodies --

// Who to write to, in the order they appear on the Get Involved page. Add the
// names, addresses and phone numbers as you collect them.
const BODIES = [
    [
        'name'  => 'Board of County Commissioners',
        'why'   => 'Approves the budget and approves zoning variances on county roads for ALPR camera usage.',
        'how'   => 'Five commissioners, one per district, are elected countywide. Write to the commissioner of your precinct and let them know you are opposed to mass surveillance and that you support the ordinance to phase it out. Copy the rest of the commissioners on the message.',
        'link'  => ['County commission directory', COUNTY_BOARD_URL],
        // The five commissioners as the county's own district pages list them.
        // These are the office lines. The county publishes a cell number for
        // each commissioner as well; we point people at the office.
        'seats' => [
            ['district' => 'District 1', 'name' => 'Christian Whitehurst', 'role' => '',
             'email' => 'bcc1cwhitehurst@sjcfl.us', 'phone' => '(904) 209-0301', 'tel' => '+19042090301'],
            ['district' => 'District 2', 'name' => 'Martin Pyszczymuka', 'role' => 'Vice-Chair',
             'email' => 'bcc2mpyszczymuka@sjcfl.us', 'phone' => '(904) 209-0302', 'tel' => '+19042090302'],
            ['district' => 'District 3', 'name' => 'Clay Murphy', 'role' => '',
             'email' => 'bcc3cmurphy@sjcfl.us', 'phone' => '(904) 209-0303', 'tel' => '+19042090303'],
            ['district' => 'District 4', 'name' => 'Krista Joseph', 'role' => '',
             'email' => 'bcc4kjoseph@sjcfl.us', 'phone' => '(904) 209-0304', 'tel' => '+19042090304'],
            ['district' => 'District 5', 'name' => 'Ann Taylor', 'role' => 'Chair',
             'email' => 'bcc5ataylor@sjcfl.us', 'phone' => '(904) 209-0305', 'tel' => '+19042090305'],
        ],
    ],
    [
        'name'  => COUNTY . ' Sheriff\'s Office',
        'why'   => 'Operates the cameras and writes the usage policy. Retention periods and search rules are set here, not by the commission.',
        'how'   => 'The sheriff is elected countywide and answers to voters directly. Write to the Sheriff and request a copy of his surveillance policies, and ask him when the cameras will be coming down.',
        'link'  => ['Sheriff\'s Office', 'https://www.sjso.org'],
        'seats' => [],
    ],
];

// ------------------------------------------------- local block on Resources --

// Appended to the Resources page after the national material.
const LOCAL_RESOURCES = [
    'id'    => 'local',
    'title' => STATE . ' and ' . COUNTY,
    'intro' => 'Florida has one of the broader public records laws in the country. Use it.',
    'links' => [
        [STATE . ' Statutes', RECORDS_LAW_URL,
         'Chapter 119 is the public records law. Chapter 286 covers open meetings.'],
        ['Government-in-the-Sunshine Manual', 'https://www.myfloridalegal.com/open-government/sunshine-manual',
         'The Attorney General\'s annual guide to what is public, who must release it and how long they may take.'],
        [LEGAL_HELP_NAME, LEGAL_HELP_URL,
         'State affiliate. Tracks surveillance legislation in Tallahassee.'],
        [COUNTY, COUNTY_SITE_URL,
         'Commission agendas, meeting video, budget documents and the records request portal.'],
        [COUNTY . ' Sheriff\'s Office', 'https://www.sjso.org',
         'Agency contact details and published policies.'],
        ['City of ' . COUNTY_SEAT, 'https://www.citystaug.com',
         'The city runs its own police department and its own procurement, separately from the county.'],
        ['Public records we have received', 'https://drive.google.com/drive/folders/1ZieGt1Gx8h4ieFz3p_Wq0wIxPxSAk5dI',
         'Contracts, the sheriff\'s plate reader policy, training material and released record sets, exactly as the agencies sent them. Read them yourself rather than taking our word for any of it.'],
    ],
];
