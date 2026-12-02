const form = document.querySelector("#search-form");
const input = document.querySelector("#query");
const status = document.querySelector("#status");
const PLANT = { name: "Iowa Army Ammunition Plant, Middletown, Iowa", latitude: 40.80944, longitude: -91.26889 };
const PLACES = {
    plant: PLANT,
    "des-moines": { name: "Burlington, Des Moines County, Iowa", latitude: 40.8075, longitude: -91.1129 },
    lee: { name: "Fort Madison, Lee County, Iowa", latitude: 40.6298, longitude: -91.315 },
    "van-buren": { name: "Keosauqua, Van Buren County, Iowa", latitude: 40.7303, longitude: -91.962 },
    "ne-missouri": { name: "Alexandria, Clark County, Missouri", latitude: 40.3598, longitude: -91.4185 },
    henderson: { name: "Gladstone, Henderson County, Illinois", latitude: 40.8648, longitude: -91.0168 }
};
const BLOCKED = /\b(porn|porno|pornography|xxx|nsfw|hentai|nude|nudity|naked|erotic|erotica|orgasm|penis|vagina|genital|genitals|fetish|onlyfans|prostitution|escort|bestiality|snuff|sex|sexual|sexting)\b/i;

let hiddenCount = 0;
let mediaCount = { pictures: 0, posts: 0 };
let map;
let marker;
let mapLayers = {};
let currentPlace = PLANT;

form.addEventListener("submit", (event) => {
    event.preventDefault();
    const query = input.value.trim();
    if (!query) {
        status.textContent = "Type a few words first.";
        return;
    }
    runSearch(query);
});

for (const id of ["#filter-country", "#filter-region", "#filter-time"]) {
    document.querySelector(id).addEventListener("change", () => runSearch(input.value.trim()));
}

document.querySelectorAll("[data-show]").forEach((box) => {
    box.addEventListener("change", () => {
        document.querySelector(box.dataset.show).classList.toggle("is-hidden", !box.checked);
        if (box.dataset.show === "#map-card" && map) {
            setTimeout(() => map.invalidateSize(), 50);
        }
    });
});

document.querySelectorAll("[data-jump]").forEach((button) => {
    button.addEventListener("click", () => {
        document.querySelectorAll("[data-jump]").forEach((item) => item.classList.remove("active"));
        button.classList.add("active");
        const target = document.querySelector(button.dataset.jump);
        target.classList.remove("is-hidden");
        const toggle = document.querySelector(`[data-show="${button.dataset.jump}"]`);
        if (toggle) toggle.checked = true;
        target.scrollIntoView({ behavior: "smooth", block: "start" });
    });
});

setupMap();
runSearch(input.value.trim());

function filters() {
    return {
        country: document.querySelector("#filter-country").value,
        region: document.querySelector("#filter-region").value,
        time: document.querySelector("#filter-time").value
    };
}

function focusedQuery(query) {
    const extra = {
        plant: ["Middletown", "Iowa Army Ammunition Plant"],
        "des-moines": ["Des Moines County", "Iowa"],
        lee: ["Lee County", "Iowa"],
        "van-buren": ["Van Buren County", "Iowa"],
        "ne-missouri": ["northeast Missouri"],
        henderson: ["Henderson County", "Illinois"]
    }[filters().region];
    return extra ? `${query} ${extra.join(" ")}` : query;
}

function runSearch(query) {
    hiddenCount = 0;
    mediaCount = { pictures: 0, posts: 0 };
    refreshStatus(query);
    document.querySelector("#count-articles").textContent = "…";
    document.querySelector("#count-news").textContent = "…";
    document.querySelector("#count-media").textContent = "…";
    loadArticles(query);
    loadNews(query);
    loadPictures(query);
    loadPosts(query);
    loadWeather(query);
}

async function loadArticles(query) {
    const box = document.querySelector("#articles");
    setMessage(box, "Loading articles…");
    try {
        const words = focusedQuery(query);
        const data = await getJson(wikiUrl("https://en.wikipedia.org", words));
        const pages = pagesFrom(data).filter((page) => allowed(words, page.title, page.extract, true)).slice(0, 3);
        document.querySelector("#count-articles").textContent = String(pages.length);
        refreshStatus(query);
        if (!pages.length) {
            setMessage(box, "No suitable articles matched these words.");
            return;
        }
        fillTextResults(box, pages.slice(0, 4).map((page) => ({
            title: page.title,
            url: page.fullurl,
            text: page.extract
        })));
    } catch {
        document.querySelector("#count-articles").textContent = "0";
        setMessage(box, "Articles could not be loaded.");
    }
}

async function loadNews(query) {
    const box = document.querySelector("#news");
    const source = document.querySelector("#news-source");
    const words = focusedQuery(query);
    setMessage(box, "Loading news…");
    try {
        const rss = `https://news.google.com/rss/search?q=${encodeURIComponent(newsWords(words))}&hl=en-US&gl=US&ceid=US:en`;
        const data = await getJson(`https://api.rss2json.com/v1/api.json?rss_url=${encodeURIComponent(rss)}`);
        const stories = (Array.isArray(data.items) ? data.items : []).filter((item) => item.title && item.link && allowed(words, item.title, item.description || "", true)).slice(0, 3);
        if (stories.length) {
            source.textContent = "Google News";
            document.querySelector("#count-news").textContent = String(stories.length);
            refreshStatus(query);
            fillTextResults(box, stories.map((item) => {
                const split = splitHeadline(item.title);
                return {
                    title: split.title,
                    url: item.link,
                    text: split.source || plainText(item.description || ""),
                    meta: formatPublished(item.pubDate)
                };
            }));
            return;
        }
    } catch {
        // Google News is busy. Fall back to the GDELT news archive.
    }

    try {
        const data = await getJson(gdeltUrl(words));
        const articles = (Array.isArray(data.articles) ? data.articles : []).filter((article) => article.title && article.url && allowed(words, article.title, article.domain, true));
        if (articles.length) {
            source.textContent = "GDELT news archive";
            const stories = articles.slice(0, 3);
            document.querySelector("#count-news").textContent = String(stories.length);
            refreshStatus(query);
            fillTextResults(box, stories.map((article) => ({
                title: article.title,
                url: article.url,
                text: article.domain || "",
                meta: formatSeen(article.seendate)
            })));
            return;
        }
    } catch {
        // The news archive is sometimes busy. Fall back to Wikinews.
    }

    try {
        const data = await getJson(wikiUrl("https://en.wikinews.org", query));
        const pages = pagesFrom(data).filter((page) => allowed(query, page.title, page.extract, true));
        source.textContent = "Wikinews";
        const stories = pages.slice(0, 3);
        document.querySelector("#count-news").textContent = String(stories.length);
        refreshStatus(query);
        if (!stories.length) {
            setMessage(box, "No suitable news stories matched these words.");
            return;
        }
        fillTextResults(box, stories.map((page) => ({
            title: page.title,
            url: page.fullurl,
            text: page.extract
        })));
        } catch {
        document.querySelector("#count-news").textContent = "0";
        setMessage(box, "News could not be loaded.");
    }
}

async function loadPictures(query) {
    const box = document.querySelector("#pictures");
    const source = document.querySelector("#pictures-source");
    setMessage(box, "Loading pictures…");
    try {
        const place = await placeFor(query);
        const date = pictureDate();
        const nice = new Date(`${date}T12:00:00`).toLocaleDateString(undefined, { month: "short", day: "numeric" });
        source.textContent = `Aerial photo and NASA satellite, ${nice}`;
        const pictures = [
            {
                title: `Close-up of ${place.name}. This aerial photo is not from the detonation day.`,
                url: "https://www.arcgis.com/home/item.html?id=10df2279f9684e4a9f6a7f08febac2a9",
                image: aerialUrl(place)
            },
            {
                title: nasaCaption(date, place.name),
                url: "https://worldview.earthdata.nasa.gov/",
                image: nasaUrl(place, date)
            }
        ];
        mediaCount.pictures = pictures.length;
        updateMediaCount();
        box.replaceChildren();
        for (const picture of pictures) {
            const figure = document.createElement("figure");
            figure.className = "picture";
            const image = document.createElement("img");
            image.src = picture.image;
            image.alt = picture.title;
            const caption = document.createElement("figcaption");
            const link = document.createElement("a");
            link.href = picture.url;
            link.target = "_blank";
            link.rel = "noopener";
            link.textContent = picture.title;
            caption.append(link);
            figure.append(image, caption);
            box.append(figure);
        }
    } catch {
        setMessage(box, "Pictures could not be loaded.");
    }
}

async function loadPosts(query) {
    const box = document.querySelector("#posts");
    const source = document.querySelector("#posts-source");
    const tag = toTag(query);
    source.textContent = `Mastodon #${tag}`;
    setMessage(box, "Loading posts…");
    try {
        let posts = [];
        try {
            posts = await getJson(
                `https://mastodon.social/api/v1/timelines/tag/${encodeURIComponent(tag)}?only_media=true&limit=12`
            );
        } catch {
            posts = [];
        }
        if (!Array.isArray(posts) || !posts.length) {
            posts = await getJson(
                `https://mastodon.social/api/v1/timelines/tag/${encodeURIComponent(tag)}?limit=12`
            );
        }
        const visible = (Array.isArray(posts) ? posts : []).filter((post) => {
            if (!post || !post.content || post.sensitive || !inTime(post.created_at)) return false;
            const text = plainText(post.content);
            const alts = (post.media_attachments || []).map((media) => media.description || "").join(" ");
            const cardTitle = post.card && post.card.title ? post.card.title : "";
            return allowed(query, text, `${alts} ${cardTitle}`, false);
        });
        mediaCount.posts = Math.min(visible.length, 5);
        updateMediaCount();
        refreshStatus(query);
        if (!visible.length) {
            setMessage(box, "No suitable public posts matched this filter.");
            return;
        }
        fillTextResults(box, visible.slice(0, 3).map((post) => ({
            title: (post.account && (post.account.display_name || post.account.username)) || "Post",
            url: post.url,
            text: plainText(post.content),
            meta: post.created_at ? new Date(post.created_at).toLocaleString() : "",
            images: postImages(post)
        })));
    } catch {
        setMessage(box, "Posts could not be loaded.");
    }
}

async function loadWeather(query) {
    const box = document.querySelector("#weather");
    const source = document.querySelector("#weather-source");
    setMessage(box, "Loading weather…");
    try {
        const place = await placeFor(query);
        moveMap(place);
        applyTimeLayer();
        const points = await getJson(
            `https://api.weather.gov/points/${place.latitude.toFixed(2)},${place.longitude.toFixed(2)}`
        );
        const stations = await getJson(points.properties.observationStations);
        const station = (stations.features || [])[0];
        if (!station) throw new Error("No weather station");
        const id = station.properties.stationIdentifier;
        source.textContent = `National Weather Service · ${station.properties.name}`;
        const day = chosenDate();
        const latest = await getJson(`https://api.weather.gov/stations/${id}/observations/latest`);
        const history = await getJson(
            `https://api.weather.gov/stations/${id}/observations?start=${day}T13:00:00Z&end=${day}T17:00:00Z&limit=20`
        );
        paintWeather(box, readingFrom(latest.properties), readingFrom(closestObservation(history.features, `${day}T15:00:00Z`)), day);
    } catch {
        try {
            const place = await placeFor(query);
            source.textContent = `Open-Meteo · ${place.name}`;
            moveMap(place);
            applyTimeLayer();
            const day = chosenDate();
            const data = await getJson(
                `https://api.open-meteo.com/v1/forecast?latitude=${place.latitude}&longitude=${place.longitude}&current=temperature_2m,wind_speed_10m,wind_direction_10m,weather_code&hourly=temperature_2m,wind_speed_10m,wind_direction_10m&timezone=America%2FChicago&temperature_unit=fahrenheit&wind_speed_unit=mph&start_date=${day}&end_date=${day}`
            );
            const current = data.current || {};
            const now = {
                temp: current.temperature_2m == null ? null : Math.round(current.temperature_2m),
                wind: current.wind_speed_10m == null ? null : Math.round(current.wind_speed_10m),
                direction: current.wind_direction_10m,
                text: weatherLabel(current.weather_code)
            };
            const blast = hourReading(data.hourly, `${day}T09:00`);
            const then = blast ? { temp: Math.round(blast.temp), wind: Math.round(blast.wind), direction: blast.direction, text: "", time: `${day}T09:00:00` } : null;
            paintWeather(box, now, then, day);
        } catch {
            setMessage(box, "Weather could not be loaded.");
        }
    }
}

function setupMap() {
    if (!window.L) return;
    map = L.map("map", { maxZoom: 18 }).setView([PLANT.latitude, PLANT.longitude], 15);
    mapLayers = {
        close: L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}", {
            attribution: "Esri World Imagery",
            maxZoom: 18
        }),
        before: nasaDay("2026-11-24"),
        day: nasaDay("2026-11-25"),
        after: nasaDay("2026-11-26")
    };
    mapLayers.close.addTo(map);
    marker = L.circleMarker([PLANT.latitude, PLANT.longitude], {
        radius: 8,
        color: "#0077b3",
        fillColor: "#009edb",
        fillOpacity: 0.9
    }).addTo(map);
    marker.bindPopup("Iowa Army Ammunition Plant. Overhead checks reported no infrastructure damage.");
    document.querySelectorAll("#map-switch button").forEach((button) => {
        button.addEventListener("click", () => showMapLayer(button.dataset.layer));
    });
    setTimeout(() => map.invalidateSize(), 150);
    window.addEventListener("resize", () => map.invalidateSize());
}

function nasaDay(date) {
    return L.tileLayer(
        `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/MODIS_Terra_CorrectedReflectance_TrueColor/default/${date}/GoogleMapsCompatible_Level9/{z}/{y}/{x}.jpg`,
        { attribution: "NASA GIBS", maxNativeZoom: 9, maxZoom: 12 }
    );
}

function showMapLayer(name) {
    if (!map || !mapLayers[name]) return;
    Object.values(mapLayers).forEach((layer) => {
        if (map.hasLayer(layer)) map.removeLayer(layer);
    });
    mapLayers[name].addTo(map);
    if (marker) marker.bringToFront();
    const zoom = name === "close" ? (currentPlace === PLANT ? 15 : 11) : 9;
    map.setView([currentPlace.latitude, currentPlace.longitude], zoom);
    document.querySelectorAll("#map-switch button").forEach((button) => {
        button.classList.toggle("active", button.dataset.layer === name);
    });
    const source = document.querySelector("#map-source");
    const when = name === "before" ? "November 24" : name === "day" ? "November 25" : "November 26";
    source.textContent = name === "close"
        ? `Esri close-up of ${currentPlace.name}`
        : `NASA MODIS satellite on ${when}`;
}

function moveMap(place) {
    currentPlace = place;
    if (!map || !marker) return;
    marker.setLatLng([place.latitude, place.longitude]);
    marker.bindPopup(place.name);
}

function newsQuery(query) {
    if (/lead|azide|ammunition|illinois|iowa/i.test(query)) {
        return "(\"lead azide\" OR \"Iowa Army Ammunition Plant\")";
    }
    return query;
}

function newsWords(query) {
    const time = filters().time;
    const day = time.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (day) {
        const start = new Date(`${time}T12:00:00Z`);
        const end = new Date(`${time}T12:00:00Z`);
        start.setUTCDate(start.getUTCDate() - 1);
        end.setUTCDate(end.getUTCDate() + 1);
        const iso = (date) => date.toISOString().slice(0, 10);
        return `${query} after:${iso(start)} before:${iso(end)}`;
    }
    if (time === "event") return `${query} after:2026-11-23 before:2026-11-27`;
    return query;
}

function gdeltUrl(query) {
    const time = filters().time;
    const range = {
        "2026-11-20": ["20261120000000", "20261120235959"],
        "2026-11-23": ["20261123000000", "20261123235959"],
        "2026-11-24": ["20261124000000", "20261124235959"],
        "2026-11-25": ["20261125000000", "20261125235959"],
        "2026-11-26": ["20261126000000", "20261126235959"],
        event: ["20261124000000", "20261126235959"]
    }[time];
    const dates = range ? `&startdatetime=${range[0]}&enddatetime=${range[1]}` : "";
    return `https://api.gdeltproject.org/api/v2/doc/doc?query=${encodeURIComponent(newsQuery(query))}&mode=ArtList&maxrecords=8&format=json&sort=datedesc${dates}`;
}

function splitHeadline(title) {
    const parts = String(title || "").split(" - ");
    if (parts.length < 2) return { title, source: "" };
    return { title: parts.slice(0, -1).join(" - "), source: parts[parts.length - 1] };
}

function formatPublished(value) {
    if (!value) return "";
    const date = new Date(String(value).replace(" ", "T"));
    if (Number.isNaN(date.getTime())) return "";
    return date.toLocaleDateString();
}

function chosenDate() {
    const time = filters().time;
    return /^\d{4}-\d{2}-\d{2}$/.test(time) ? time : "2026-11-25";
}

function pictureDate() {
    const time = filters().time;
    return /^\d{4}-\d{2}-\d{2}$/.test(time) ? time : "2026-11-24";
}

function applyTimeLayer() {
    const time = filters().time;
    const layer = time === "2026-11-24" ? "before" : time === "2026-11-25" ? "day" : time === "2026-11-26" ? "after" : "close";
    showMapLayer(layer);
}

function aerialUrl(place) {
    const south = place.latitude - 0.03;
    const north = place.latitude + 0.03;
    const west = place.longitude - 0.04;
    const east = place.longitude + 0.04;
    const bbox = [west, south, east, north].map((value) => value.toFixed(4)).join(",");
    return `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/export?bbox=${bbox}&bboxSR=4326&size=1200,800&format=jpg&f=image`;
}

function nasaUrl(place, date) {
    const south = (place.latitude - 0.35).toFixed(3);
    const north = (place.latitude + 0.35).toFixed(3);
    const west = (place.longitude - 0.45).toFixed(3);
    const east = (place.longitude + 0.45).toFixed(3);
    return `https://gibs.earthdata.nasa.gov/wms/epsg4326/best/wms.cgi?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap&LAYERS=MODIS_Terra_CorrectedReflectance_TrueColor&FORMAT=image/jpeg&CRS=EPSG:4326&BBOX=${south},${west},${north},${east}&WIDTH=1200&HEIGHT=800&TIME=${date}`;
}

function nasaCaption(date, name) {
    const when = new Date(`${date}T12:00:00`).toLocaleDateString(undefined, { month: "long", day: "numeric" });
    if (date === "2026-11-25" || date === "2026-11-26") {
        return `NASA satellite over ${name} on ${when}. Clouds cover the ground, so this cannot show damage.`;
    }
    return `NASA satellite over ${name} on ${when}. This view is too coarse to show one barrel.`;
}

function inTime(iso) {
    const time = filters().time;
    if (time === "all") return true;
    if (!iso) return false;
    const day = iso.slice(0, 10);
    if (time === "event") return day >= "2026-11-24" && day <= "2026-11-26";
    return day === time;
}

function readingFrom(props) {
    if (!props || !props.temperature || props.temperature.value == null) return null;
    const wind = props.windSpeed && props.windSpeed.value;
    const direction = props.windDirection && props.windDirection.value;
    return {
        temp: Math.round(props.temperature.value * 9 / 5 + 32),
        wind: wind == null ? null : Math.round(wind * 0.621371),
        direction,
        text: props.textDescription || "",
        time: props.timestamp || ""
    };
}

function closestObservation(features, stamp) {
    const target = new Date(stamp).getTime();
    let best = null;
    let bestGap = Infinity;
    for (const feature of features || []) {
        const props = feature && feature.properties;
        if (!props || !props.timestamp || !props.temperature || props.temperature.value == null) continue;
        const gap = Math.abs(new Date(props.timestamp).getTime() - target);
        if (gap < bestGap) {
            best = props;
            bestGap = gap;
        }
    }
    return best;
}

function paintWeather(box, now, then, day) {
    box.replaceChildren();
    const temp = document.createElement("p");
    temp.className = "temp";
    temp.textContent = now && now.temp != null ? `${now.temp}°F` : "–";
    const line = document.createElement("p");
    line.className = "weather-line";
    const wind = now && now.wind != null ? `Wind ${now.wind} mph${now.direction == null ? "" : ` from the ${windFrom(now.direction)}`}` : "";
    line.textContent = [now && now.text, wind].filter(Boolean).join(" · ") || "Current conditions";
    box.append(temp, line);
    if (then && then.temp != null) {
        const note = document.createElement("p");
        note.className = "weather-line";
        const when = new Date(`${day}T12:00:00`).toLocaleDateString(undefined, { month: "short", day: "numeric" });
        const clock = then.time ? new Date(then.time).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" }) : "morning";
        const detail = [
            `${then.temp}°F`,
            then.text ? then.text.toLowerCase() : "",
            then.wind == null ? "" : `wind ${then.wind} mph from the ${windFrom(then.direction)}`
        ].filter(Boolean).join(", ");
        note.textContent = `On ${when} at ${clock}: ${detail}.`;
        box.append(note);
    }
}

function hourReading(hourly, stamp) {
    if (!hourly || !Array.isArray(hourly.time)) return null;
    const index = hourly.time.indexOf(stamp);
    if (index < 0) return null;
    return {
        temp: hourly.temperature_2m[index],
        wind: hourly.wind_speed_10m[index],
        direction: hourly.wind_direction_10m[index]
    };
}

function windFrom(degrees) {
    const names = ["north", "northeast", "east", "southeast", "south", "southwest", "west", "northwest"];
    const index = Math.round((((degrees % 360) + 360) % 360) / 45) % 8;
    return names[index];
}

async function placeFor(query) {
    const { region } = filters();
    if (PLACES[region]) return PLACES[region];
    if (/illinois|iowa|missouri|lead|azide|ammunition|middletown/i.test(query)) return PLACES.plant;
    try {
        const data = await getJson(
            `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(query)}&count=5&language=en&format=json`
        );
        const hit = (data.results || []).find((item) => item.country_code === "US");
        if (!hit) return PLANT;
        return {
            name: hit.admin1 ? `${hit.name}, ${hit.admin1}` : hit.name,
            latitude: hit.latitude,
            longitude: hit.longitude
        };
    } catch {
        return PLANT;
    }
}

function weatherLabel(code) {
    if (code === 0) return "Clear";
    if (code <= 3) return "Cloudy";
    if (code <= 48) return "Fog";
    if (code <= 67) return "Rain";
    if (code <= 77) return "Snow";
    if (code <= 82) return "Showers";
    return "Storms";
}

function allowed(query, title, text, requireMatch) {
    const blob = `${title || ""} ${text || ""}`;
    if (BLOCKED.test(blob)) {
        hiddenCount += 1;
        return false;
    }
    if (requireMatch && !isRelevant(query, blob)) {
        hiddenCount += 1;
        return false;
    }
    return true;
}

function isRelevant(query, text) {
    const skip = new Set(["the", "and", "for", "with", "from", "that", "this", "near"]);
    const words = (query.toLowerCase().match(/[a-z0-9]+/g) || []).filter((word) => word.length > 2 && !skip.has(word));
    if (!words.length) return true;
    const haystack = (text || "").toLowerCase();
    return words.some((word) => haystack.includes(word));
}

function refreshStatus() {
    status.textContent = "";
}

function updateMediaCount() {
    document.querySelector("#count-media").textContent = String(mediaCount.pictures + mediaCount.posts);
}

function bestNasaImage(links) {
    const list = Array.isArray(links) ? links : [];
    const ranked = [...list].sort((a, b) => (b.width || 0) - (a.width || 0));
    const fit = ranked.find((link) => link.href && (!link.size || link.size < 2500000));
    return (fit || list[0] || {}).href || "";
}

function postImages(post) {
    const images = [];
    for (const media of post.media_attachments || []) {
        const src = safeImage(media.url || media.preview_url);
        if (media.type === "image" && src) {
            images.push({ src, alt: media.description || "Image attached to this post" });
        }
    }
    if (!images.length && post.card) {
        const src = safeImage(post.card.image);
        if (src) images.push({ src, alt: post.card.title || "Image linked from this post" });
    }
    return images.slice(0, 2);
}

function safeImage(url) {
    return typeof url === "string" && url.startsWith("https://") ? url : "";
}

function wikiUrl(site, query) {
    const params = new URLSearchParams({
        action: "query",
        generator: "search",
        gsrsearch: query,
        gsrlimit: "8",
        prop: "extracts|info",
        inprop: "url",
        exintro: "1",
        explaintext: "1",
        exchars: "320",
        format: "json",
        origin: "*"
    });
    return `${site}/w/api.php?${params.toString()}`;
}

function pagesFrom(data) {
    const pages = data.query && data.query.pages ? Object.values(data.query.pages) : [];
    return pages
        .filter((page) => page && page.title && page.fullurl)
        .sort((a, b) => (a.index || 0) - (b.index || 0));
}

function toTag(query) {
    const words = query.toLowerCase().match(/[a-z0-9]+/g) || [];
    return (words.slice(0, 2).join("") || "news").slice(0, 40);
}

function fillTextResults(box, items) {
    box.replaceChildren();
    for (const item of items) {
        const block = document.createElement("article");
        block.className = "result";
        const heading = document.createElement("h3");
        if (item.url) {
            const link = document.createElement("a");
            link.href = item.url;
            link.target = "_blank";
            link.rel = "noopener";
            link.textContent = item.title;
            heading.append(link);
        } else {
            heading.textContent = item.title;
        }
        block.append(heading);
        if (item.images && item.images.length) {
            const gallery = document.createElement("div");
            gallery.className = "post-images";
            for (const image of item.images) {
                const photo = document.createElement("img");
                photo.src = image.src;
                photo.alt = image.alt || "";
                gallery.append(photo);
            }
            block.append(gallery);
        }
        const text = document.createElement("p");
        text.textContent = shorten(item.text, 280);
        block.append(text);
        if (item.meta) {
            const meta = document.createElement("p");
            meta.className = "meta";
            meta.textContent = item.meta;
            block.append(meta);
        }
        box.append(block);
    }
}

function setMessage(box, message) {
    box.replaceChildren();
    const note = document.createElement("p");
    note.className = "empty";
    note.textContent = message;
    box.append(note);
}

function plainText(html) {
    const holder = document.createElement("div");
    holder.innerHTML = html || "";
    return holder.textContent
        .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
        .replace(/\s+/g, " ")
        .trim();
}

function formatSeen(value) {
    if (!value || value.length < 8) return "";
    const date = new Date(`${value.slice(0, 4)}-${value.slice(4, 6)}-${value.slice(6, 8)}T00:00:00Z`);
    if (Number.isNaN(date.getTime())) return "";
    return date.toLocaleDateString();
}

function shorten(text, limit) {
    const clean = (text || "").replace(/\s+/g, " ").trim();
    if (clean.length <= limit) return clean;
    return `${clean.slice(0, limit).trim()}…`;
}

async function getJson(url) {
    const response = await fetch(url, { signal: AbortSignal.timeout(20000) });
    if (!response.ok) throw new Error(String(response.status));
    return response.json();
}
