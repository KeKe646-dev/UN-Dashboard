// Template: how this dashboard talks to free (open) APIs.
// An API is a link that returns data instead of a web page.
// The data comes back as JSON: text in { } and [ ] that JavaScript can read.
//
// Every source in app.js follows the same 4 steps:
//   1. Build a link that includes the search words.
//   2. fetch that link.
//   3. Turn the answer into JSON.
//   4. Pick out the title, link, picture, or temperature and show it.
//
// None of the APIs below need a key. AccuWeather does, so it is not used here.

async function getJson(url) {
    const response = await fetch(url);
    if (!response.ok) {
        throw new Error("The API said no: " + response.status);
    }
    return response.json();
}

// Replace these words, then call one of the functions below.
const searchWords = "lead azide Illinois";

// --- Articles: Wikipedia ----------------------------------------------------
// Docs: https://www.mediawiki.org/wiki/API:Search
// The useful part is data.query.pages. Each page has title, fullurl, extract.

async function loadArticles(words) {
    const link =
        "https://en.wikipedia.org/w/api.php?action=query&generator=search" +
        "&gsrsearch=" + encodeURIComponent(words) +
        "&gsrlimit=4&prop=extracts|info&inprop=url&exintro=1&explaintext=1" +
        "&exchars=320&format=json&origin=*";

    const data = await getJson(link);
    const pages = Object.values(data.query.pages);

    return pages.map((page) => ({
        title: page.title,
        url: page.fullurl,
        summary: page.extract
    }));
}

// --- News: GDELT ------------------------------------------------------------
// Docs: https://blog.gdeltproject.org/gdelt-doc-2-0-api-debuts/
// If the search has OR in it, wrap the whole search in ( ).
// The useful part is data.articles[]. Each one has title, url, domain, seendate.

async function loadNews(words) {
    const link =
        "https://api.gdeltproject.org/api/v2/doc/doc?query=" +
        encodeURIComponent(words) +
        "&mode=ArtList&maxrecords=4&format=json&sort=datedesc";

    const data = await getJson(link);
    return (data.articles || []).map((story) => ({
        title: story.title,
        url: story.url,
        site: story.domain
    }));
}

// --- Satellite pictures: NASA image library ---------------------------------
// Docs: https://images.nasa.gov/docs/images.nasa.gov/docs/images-api.html
// The useful part is data.collection.items[].
// links has the picture file. data[0].title is the caption.

async function loadPictures(words) {
    const link =
        "https://images-api.nasa.gov/search?q=" +
        encodeURIComponent(words) +
        "&media_type=image";

    const data = await getJson(link);
    const items = (data.collection && data.collection.items) || [];

    return items.slice(0, 4).map((item) => ({
        title: item.data[0].title,
        image: item.links[0].href
    }));
}

// The map uses picture tiles, not JSON.
// Close-up of the plant (Esri):
//   https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}
// NASA day picture (change the date):
//   https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/MODIS_Terra_CorrectedReflectance_TrueColor/default/2026-11-25/GoogleMapsCompatible_Level9/{z}/{y}/{x}.jpg

// --- Social posts: Mastodon -------------------------------------------------
// Docs: https://docs.joinmastodon.org/methods/timelines/#tag
// The answer is a list. Each post has account.display_name, content, url.
// Pictures are in media_attachments[].url.

async function loadPosts(tag) {
    const link =
        "https://mastodon.social/api/v1/timelines/tag/" +
        encodeURIComponent(tag) +
        "?limit=4";

    const posts = await getJson(link);
    return posts.map((post) => ({
        name: post.account.display_name,
        text: post.content,
        url: post.url
    }));
}

// --- Weather: Open-Meteo ----------------------------------------------------
// Docs: https://open-meteo.com/en/docs
// No key. latitude and longitude pick the place.
// The plant is about 40.79, -91.24.
// The useful part is data.current.

async function loadWeather() {
    const link =
        "https://api.open-meteo.com/v1/forecast?latitude=40.79&longitude=-91.24" +
        "&current=temperature_2m,wind_speed_10m,weather_code" +
        "&temperature_unit=fahrenheit&wind_speed_unit=mph";

    const data = await getJson(link);
    return {
        temperatureF: data.current.temperature_2m,
        windMph: data.current.wind_speed_10m
    };
}

// --- Try one ---------------------------------------------------------------
// In the browser console on the dashboard page, paste:
//
//   loadArticles("lead azide Illinois").then(console.log)
//
// You should see a short list of titles and links.
// To add a new source, copy one function, change the link, and change the fields you return.
