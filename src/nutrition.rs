use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::HashSet;
use std::fs;
use std::path::PathBuf;
use std::process::Command;
use std::time::{SystemTime, UNIX_EPOCH};

#[cfg(windows)]
fn no_window(cmd: &mut Command) -> &mut Command {
    use std::os::windows::process::CommandExt;
    cmd.creation_flags(0x08000000)
}

#[cfg(not(windows))]
fn no_window(cmd: &mut Command) -> &mut Command {
    cmd
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct GroceryDeal {
    pub id: String,
    pub store: String,
    pub title: String,
    pub unit_size: String,
    pub price_label: String,
    pub old_price_label: String,
    pub promo_badge: String,
    pub category: String, // "Protein" | "Dairy & Eggs" | "Carbs & Grains" | "Fruit & Veg" | "Healthy Fats"
    pub halal_safe: bool,
    pub fitness_score: u8, // 1..3
    pub url: String,
}

fn curl_get_text(url: &str, timeout_secs: u32) -> Option<String> {
    let mut cmd = Command::new("curl");
    cmd.args([
        "-sS",
        "-L",
        "--max-time",
        &timeout_secs.to_string(),
        "--connect-timeout",
        "6",
        "-H",
        "User-Agent: VektorFitness/1.0 (Personal Training App; Mozilla/5.0)",
        "-H",
        "Accept: text/html,application/json,*/*;q=0.8",
        url,
    ]);
    no_window(&mut cmd);
    let out = cmd.output().ok()?;
    if !out.status.success() {
        return None;
    }
    String::from_utf8(out.stdout).ok()
}

fn curl_post_text(url: &str, body: &str, timeout_secs: u32) -> Option<String> {
    let mut cmd = Command::new("curl");
    cmd.args([
        "-sS",
        "-L",
        "--max-time",
        &timeout_secs.to_string(),
        "--connect-timeout",
        "6",
        "-H",
        "User-Agent: VektorFitness/1.0 (Personal Training App)",
        "-H",
        "Content-Type: application/x-www-form-urlencoded",
        "--data-raw",
        body,
        url,
    ]);
    no_window(&mut cmd);
    let out = cmd.output().ok()?;
    if !out.status.success() {
        return None;
    }
    String::from_utf8(out.stdout).ok()
}

fn is_non_halal(title_lower: &str) -> bool {
    const HARAM: &[&str] = &[
        "varken",
        "spek",
        "ham",
        "bacon",
        "chorizo",
        "salami",
        "fricandeau",
        "slavink",
        "rookworst",
        "knaks",
        "knackworst",
        "spareribs",
        "karbonade",
        "procureur",
        "shoarma varken",
        "gelatine",
        "bier",
        "wijn",
        "prosecco",
        "champagne",
        "wodka",
        "whisky",
        "gin ",
        "rum ",
        "likeur",
        "port ",
        "cider",
        "pils",
        "hertog jan",
        "heineken",
        "amstel",
        "grolsch",
        "jupiler",
        "desperados",
        "baileys",
        "kasteel",
        "saucisse",
        "pork",
        "lard",
        "prosciutto",
        "pancetta",
        "serrano",
        "cervelaat",
        "leverworst",
        "boterhamworst",
        "grillworst varken",
        "babi",
        "rollade varken",
        "gourmet varken",
    ];
    HARAM.iter().any(|k| title_lower.contains(k))
}

fn classify_fitness_item(title: &str) -> Option<(&'static str, u8)> {
    let s = title.to_lowercase();
    // Skip obvious junk/non-food/sweets/alcohol
    const SKIP: &[&str] = &[
        "chips", "koek", "chocola", "snoep", "taart", "gebak", "ijs ", "roomijs",
        "cola", "fanta", "sprite", "frisdrank", "energy", "red bull", "wasmiddel",
        "toiletpapier", "shampoo", "tandpasta", "kattenvoer", "hondenvoer", "bloembol",
        "kaars", "kerstboom", "servet", "bier", "wijn", "prosecco", "champagne",
        "borrel", "bitterbal", "frikandel", "kroket", "pizza", "mayonaise", "saus ",
        "slagroom", "donut", "croissant", "stroopwafel", "drop ", "winegum",
    ];
    if SKIP.iter().any(|k| s.contains(k)) {
        return None;
    }

    // Tier 1: High-protein muscle builders
    const PROTEIN: &[&str] = &[
        "kipfilet", "kipdij", "kipblok", "kippen", "kip ", "kalkoen", "runder",
        "biefstuk", "gehakt", "tartaar", "tonijn", "zalm", "makreel", "kabeljauw",
        "haring", "garnalen", "visfilet", "pangasius", "tilapia", "sardien",
        "tofu", "tempeh", "linzen", "kikkererwt", "zwarte bonen", "kidneybonen",
        "proteine", "protein", "whey", "eiwit", "falafel", "halal",
    ];
    if PROTEIN.iter().any(|k| s.contains(k)) {
        return Some(("Protein", 3));
    }

    // Tier 2: Dairy & Eggs
    const DAIRY: &[&str] = &[
        "kwark", "skyr", "griekse yoghurt", "yoghurt", "eieren", "scharrelei",
        "vrije uitloop", "huttenkase", "hüttenkäse", "cottage cheese", "melk",
        "sojadrink", "mozzarella", "30+ kaas", "20+ kaas", "zuivelspread",
    ];
    if DAIRY.iter().any(|k| s.contains(k)) {
        return Some(("Dairy & Eggs", 3));
    }

    // Tier 3: Clean Carbs & Grains
    const CARBS: &[&str] = &[
        "havermout", "haver", "rijst", "basmati", "zilvervlies", "quinoa", "couscous",
        "volkoren", "pasta", "zoete aardappel", "aardappel", "wrap", "bulgur",
        "muesli", "granola", "bruin brood", "roggebrood", "bonen",
    ];
    if CARBS.iter().any(|k| s.contains(k)) {
        return Some(("Carbs & Grains", 2));
    }

    // Tier 4: Healthy Fats
    const FATS: &[&str] = &[
        "pindakaas", "amandel", "walnoot", "walnoten", "cashew", "notenmix",
        "avocado", "olijfolie", "lijnzaad", "chiazaad", "pistache", "hazelnoot",
    ];
    if FATS.iter().any(|k| s.contains(k)) {
        return Some(("Healthy Fats", 2));
    }

    // Tier 5: Fruit & Vegetables
    const PRODUCE: &[&str] = &[
        "broccoli", "spinazie", "bloemkool", "courgette", "paprika", "tomaat",
        "komkommer", "wortel", "sperziebonen", "boerenkool", "champignon",
        "banaan", "bananen", "appel", "blauwe bessen", "bessen", "aardbei",
        "framboos", "kiwi", "sinaasappel", "mandarijn", "mango", "granaatappel",
        "fruitsalade", "roerbak", "groentemix", "verspakket", "salade",
    ];
    if PRODUCE.iter().any(|k| s.contains(k)) {
        return Some(("Fruit & Veg", 2));
    }

    None
}

fn fetch_dirk_deals() -> Vec<GroceryDeal> {
    let mut out = Vec::new();
    let Some(html) = curl_get_text("https://www.dirk.nl/aanbiedingen", 12) else {
        return out;
    };
    let marker = "id=\"__NUXT_DATA__\"";
    let Some(mpos) = html.find(marker) else {
        return out;
    };
    let after = &html[mpos..];
    let Some(gt) = after.find('>') else {
        return out;
    };
    let rest = &after[gt + 1..];
    let Some(end) = rest.find("</script>") else {
        return out;
    };
    let Ok(Value::Array(arr)) = serde_json::from_str::<Value>(&rest[..end]) else {
        return out;
    };

    fn resolve_nuxt<'a>(arr: &'a [Value], v: Option<&'a Value>) -> Option<&'a Value> {
        let val = v?;
        if let Some(idx) = val.as_u64() {
            arr.get(idx as usize)
        } else {
            Some(val)
        }
    }

    let mut seen = HashSet::new();
    for item in &arr {
        let Some(obj) = item.as_object() else {
            continue;
        };
        if !obj.contains_key("offerPrice") || !obj.contains_key("productInformation") {
            continue;
        }
        let Some(pi) = resolve_nuxt(&arr, obj.get("productInformation")).and_then(|v| v.as_object()) else {
            continue;
        };
        let title = resolve_nuxt(&arr, pi.get("headerText"))
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .trim();
        if title.is_empty() {
            continue;
        }
        let Some((cat, score)) = classify_fitness_item(title) else {
            continue;
        };
        let pkg = resolve_nuxt(&arr, pi.get("packaging"))
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .trim()
            .to_string();
        let offer_p = resolve_nuxt(&arr, obj.get("offerPrice")).and_then(|v| v.as_f64()).unwrap_or(0.0);
        let norm_p = resolve_nuxt(&arr, obj.get("normalPrice")).and_then(|v| v.as_f64()).unwrap_or(0.0);
        if offer_p <= 0.0 {
            continue;
        }
        let key = title.to_lowercase();
        if !seen.insert(key.clone()) {
            continue;
        }
        let halal_safe = !is_non_halal(&key);
        let pct = if norm_p > offer_p {
            format!("-{}%", (((norm_p - offer_p) / norm_p) * 100.0).round() as u32)
        } else {
            "Weekly Deal".to_string()
        };
        out.push(GroceryDeal {
            id: format!("dirk-{}", out.len()),
            store: "Dirk".to_string(),
            title: title.to_string(),
            unit_size: pkg,
            price_label: format!("EUR {:.2}", offer_p),
            old_price_label: if norm_p > offer_p { format!("EUR {:.2}", norm_p) } else { String::new() },
            promo_badge: pct,
            category: cat.to_string(),
            halal_safe,
            fitness_score: score,
            url: "https://www.dirk.nl/aanbiedingen".to_string(),
        });
    }
    out
}

fn extract_json_str(chunk: &str, key: &str) -> String {
    let pat = format!("\"{key}\":\"");
    let Some(s) = chunk.find(&pat) else {
        return String::new();
    };
    let rest = &chunk[s + pat.len()..];
    let mut out = String::new();
    let mut esc = false;
    for ch in rest.chars() {
        if esc {
            out.push(ch);
            esc = false;
        } else if ch == '\\' {
            esc = true;
        } else if ch == '"' {
            break;
        } else {
            out.push(ch);
        }
    }
    out
}

fn fetch_ah_deals() -> Vec<GroceryDeal> {
    let mut out = Vec::new();
    let Some(html) = curl_get_text("https://www.ah.nl/bonus", 12) else {
        return out;
    };
    let unesc = html.replace("\\\"", "\"");
    let needle = "\"__typename\":\"Promotion\"";
    let mut pos = 0;
    let mut seen = HashSet::new();

    while let Some(rel) = unesc[pos..].find(needle) {
        let start = pos + rel;
        pos = start + needle.len();
        let end = (start + 1500).min(unesc.len());
        let mut safe_end = end;
        while safe_end > start && !unesc.is_char_boundary(safe_end) {
            safe_end -= 1;
        }
        let chunk = &unesc[start..safe_end];
        let title = extract_json_str(chunk, "title");
        if title.is_empty() {
            continue;
        }
        let Some((cat, score)) = classify_fitness_item(&title) else {
            continue;
        };
        let key = title.to_lowercase();
        if !seen.insert(key.clone()) {
            continue;
        }
        let unit = extract_json_str(chunk, "salesUnitSize");
        let web_path = extract_json_str(chunk, "webPath");
        let top_txt = extract_json_str(chunk, "topText");
        let mid_txt = extract_json_str(chunk, "centerText");
        let bot_txt = extract_json_str(chunk, "bottomText");
        let badge = [top_txt, mid_txt, bot_txt]
            .into_iter()
            .filter(|s| !s.is_empty())
            .collect::<Vec<_>>()
            .join(" ");
        let halal_safe = !is_non_halal(&key);
        let url = if web_path.starts_with('/') {
            format!("https://www.ah.nl{web_path}")
        } else {
            "https://www.ah.nl/bonus".to_string()
        };
        out.push(GroceryDeal {
            id: format!("ah-{}", out.len()),
            store: "Albert Heijn".to_string(),
            title,
            unit_size: unit,
            price_label: if !badge.is_empty() { badge.clone() } else { "AH Bonus".to_string() },
            old_price_label: String::new(),
            promo_badge: if !badge.is_empty() { badge } else { "AH Bonus".to_string() },
            category: cat.to_string(),
            halal_safe,
            fitness_score: score,
            url,
        });
    }
    out
}

fn fetch_aldi_deals() -> Vec<GroceryDeal> {
    let mut out = Vec::new();
    let Some(html) = curl_get_text("https://www.aldi.nl/aanbiedingen.html", 12) else {
        return out;
    };
    let needle = "type=\"application/ld+json\"";
    let mut pos = 0;
    let mut seen = HashSet::new();

    while let Some(rel) = html[pos..].find(needle) {
        let start = pos + rel;
        let Some(gt) = html[start..].find('>') else { break };
        let body_start = start + gt + 1;
        let Some(end_rel) = html[body_start..].find("</script>") else { break };
        pos = body_start + end_rel + 9;
        let raw = html[body_start..body_start + end_rel].trim();
        let Ok(val) = serde_json::from_str::<Value>(raw) else {
            continue;
        };
        let t = val.get("@type").and_then(|v| v.as_str()).unwrap_or("");
        if t != "Product" {
            continue;
        }
        let name = val.get("name").and_then(|v| v.as_str()).unwrap_or("").trim();
        if name.is_empty() {
            continue;
        }
        let Some((cat, score)) = classify_fitness_item(name) else {
            continue;
        };
        let key = name.to_lowercase();
        if !seen.insert(key.clone()) {
            continue;
        }
        let offer = val.get("offers");
        let price_val = offer
            .and_then(|o| o.get("price"))
            .and_then(|p| p.as_str().map(|s| s.to_string()).or_else(|| p.as_f64().map(|f| format!("{f:.2}"))))
            .unwrap_or_default();
        let url = offer
            .and_then(|o| o.get("url"))
            .and_then(|u| u.as_str())
            .filter(|s| s.starts_with("http"))
            .unwrap_or("https://www.aldi.nl/aanbiedingen.html")
            .to_string();
        let halal_safe = !is_non_halal(&key);
        out.push(GroceryDeal {
            id: format!("aldi-{}", out.len()),
            store: "ALDI".to_string(),
            title: name.to_string(),
            unit_size: String::new(),
            price_label: if !price_val.is_empty() { format!("EUR {price_val}") } else { "ALDI Deal".to_string() },
            old_price_label: String::new(),
            promo_badge: "ALDI Weekly".to_string(),
            category: cat.to_string(),
            halal_safe,
            fitness_score: score,
            url,
        });
    }
    out
}

fn deals_cache_path() -> PathBuf {
    let dir = dirs::data_local_dir()
        .unwrap_or_else(|| PathBuf::from("."))
        .join("Vektor");
    let _ = fs::create_dir_all(&dir);
    dir.join("nl_deals_cache_v1.json")
}

pub fn fetch_nl_weekly_deals(force_refresh: bool) -> Result<Value, String> {
    let cp = deals_cache_path();
    let now_secs = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);

    if !force_refresh && cp.is_file() {
        if let Ok(raw) = fs::read_to_string(&cp) {
            if let Ok(cached) = serde_json::from_str::<Value>(&raw) {
                let ts = cached.get("fetched_at_unix").and_then(|v| v.as_u64()).unwrap_or(0);
                let cnt = cached.get("deals").and_then(|v| v.as_array()).map(|a| a.len()).unwrap_or(0);
                if cnt > 0 && now_secs.saturating_sub(ts) < 21600 {
                    return Ok(cached);
                }
            }
        }
    }

    let mut all = Vec::new();
    let mut stores_live = Vec::new();

    std::thread::scope(|s| {
        let h_dirk = s.spawn(fetch_dirk_deals);
        let h_ah = s.spawn(fetch_ah_deals);
        let h_aldi = s.spawn(fetch_aldi_deals);

        if let Ok(mut d) = h_dirk.join() {
            if !d.is_empty() {
                stores_live.push("Dirk");
                all.append(&mut d);
            }
        }
        if let Ok(mut a) = h_ah.join() {
            if !a.is_empty() {
                stores_live.push("Albert Heijn");
                all.append(&mut a);
            }
        }
        if let Ok(mut al) = h_aldi.join() {
            if !al.is_empty() {
                stores_live.push("ALDI");
                all.append(&mut al);
            }
        }
    });

    // Sort highest fitness score first (Protein & Dairy/Eggs at top)
    all.sort_by(|a, b| b.fitness_score.cmp(&a.fitness_score).then_with(|| a.store.cmp(&b.store)));

    let payload = json!({
        "ok": true,
        "fetched_at_unix": now_secs,
        "stores_live": stores_live,
        "count": all.len(),
        "deals": all,
    });

    if let Ok(txt) = serde_json::to_string(&payload) {
        let _ = fs::write(&cp, txt);
    }
    Ok(payload)
}

fn url_encode_simple(s: &str) -> String {
    let mut out = String::new();
    for b in s.as_bytes() {
        match *b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' => out.push(*b as char),
            b' ' => out.push('+'),
            _ => out.push_str(&format!("%{:02X}", b)),
        }
    }
    out
}

fn haversine_km(lat1: f64, lon1: f64, lat2: f64, lon2: f64) -> f64 {
    let r = 6371.0;
    let dlat = (lat2 - lat1).to_radians();
    let dlon = (lon2 - lon1).to_radians();
    let a = (dlat / 2.0).sin().powi(2)
        + lat1.to_radians().cos() * lat2.to_radians().cos() * (dlon / 2.0).sin().powi(2);
    2.0 * r * a.sqrt().asin()
}

fn folder_link_for_store(name: &str, country_code: &str) -> Option<&'static str> {
    let n = name.to_lowercase();
    if n.contains("albert heijn") || n == "ah" || n.starts_with("ah ") {
        return Some("https://www.ah.nl/bonus");
    }
    if n.contains("dirk") {
        return Some("https://www.dirk.nl/aanbiedingen");
    }
    if n.contains("vomar") {
        return Some("https://www.vomar.nl/aanbiedingen");
    }
    if n.contains("jumbo") {
        return Some("https://www.jumbo.com/aanbiedingen");
    }
    if n.contains("lidl") {
        return Some(if country_code == "de" {
            "https://www.lidl.de/c/billiger-montag/a10006065"
        } else if country_code == "gb" {
            "https://www.lidl.co.uk/c/weekly-offers/a10012465"
        } else {
            "https://www.lidl.nl/c/aanbiedingen/a10008785"
        });
    }
    if n.contains("aldi") {
        return Some(if country_code == "gb" {
            "https://www.aldi.co.uk/specialbuys"
        } else if country_code == "us" {
            "https://www.aldi.us/weekly-specials/this-weeks-aldi-finds/"
        } else {
            "https://www.aldi.nl/aanbiedingen.html"
        });
    }
    if n.contains("plus") {
        return Some("https://www.plus.nl/aanbiedingen");
    }
    if n.contains("hoogvliet") {
        return Some("https://www.hoogvliet.com/aanbiedingen");
    }
    if n.contains("dekamarkt") {
        return Some("https://www.dekamarkt.nl/aanbiedingen");
    }
    if n.contains("rewe") {
        return Some("https://www.rewe.de/angebote/");
    }
    if n.contains("tesco") {
        return Some("https://www.tesco.com/groceries/en-GB/promotions");
    }
    if n.contains("walmart") {
        return Some("https://www.walmart.com/shop/deals");
    }
    None
}

/// Finds real nearby supermarkets & halal butchers anywhere worldwide using OpenStreetMap Nominatim + Overpass API.
pub fn find_nearby_stores(query: &str) -> Result<Value, String> {
    let q = query.trim();
    if q.is_empty() {
        return Err("Enter a city or postcode (e.g. Haarlem, Amsterdam, London, Berlin).".to_string());
    }

    let nom_url = format!(
        "https://nominatim.openstreetmap.org/search?q={}&format=json&limit=1&addressdetails=1",
        url_encode_simple(q)
    );
    let Some(nom_raw) = curl_get_text(&nom_url, 10) else {
        return Err("Could not reach OpenStreetMap location lookup right now.".to_string());
    };
    let Ok(Value::Array(places)) = serde_json::from_str::<Value>(&nom_raw) else {
        return Err("Invalid response from location service.".to_string());
    };
    let Some(first) = places.first() else {
        return Err(format!("Could not locate '{q}'. Try a city name like 'Haarlem, Netherlands'."));
    };

    let lat: f64 = first.get("lat").and_then(|v| v.as_str()).and_then(|s| s.parse().ok()).unwrap_or(52.3874);
    let lon: f64 = first.get("lon").and_then(|v| v.as_str()).and_then(|s| s.parse().ok()).unwrap_or(4.6462);
    let display_name = first.get("display_name").and_then(|v| v.as_str()).unwrap_or(q).to_string();
    let country_code = first
        .get("address")
        .and_then(|a| a.get("country_code"))
        .and_then(|v| v.as_str())
        .unwrap_or("nl")
        .to_lowercase();

    let overpass_q = format!(
        "data=[out:json][timeout:12];(node[\"shop\"~\"supermarket|butcher\"](around:2800,{lat:.5},{lon:.5});way[\"shop\"~\"supermarket|butcher\"](around:2800,{lat:.5},{lon:.5}););out center 45;"
    );

    let mut stores = Vec::new();
    if let Some(ov_raw) = curl_post_text("https://overpass-api.de/api/interpreter", &overpass_q, 14) {
        if let Ok(ov_json) = serde_json::from_str::<Value>(&ov_raw) {
            if let Some(els) = ov_json.get("elements").and_then(|v| v.as_array()) {
                let mut seen = HashSet::new();
                for el in els {
                    let Some(tags) = el.get("tags").and_then(|v| v.as_object()) else {
                        continue;
                    };
                    let name = tags
                        .get("name")
                        .and_then(|v| v.as_str())
                        .or_else(|| tags.get("brand").and_then(|v| v.as_str()))
                        .unwrap_or("")
                        .trim();
                    if name.is_empty() {
                        continue;
                    }
                    let el_lat = el
                        .get("lat")
                        .and_then(|v| v.as_f64())
                        .or_else(|| el.get("center").and_then(|c| c.get("lat")).and_then(|v| v.as_f64()))
                        .unwrap_or(lat);
                    let el_lon = el
                        .get("lon")
                        .and_then(|v| v.as_f64())
                        .or_else(|| el.get("center").and_then(|c| c.get("lon")).and_then(|v| v.as_f64()))
                        .unwrap_or(lon);
                    let dist_km = haversine_km(lat, lon, el_lat, el_lon);
                    let shop_type = tags.get("shop").and_then(|v| v.as_str()).unwrap_or("supermarket");
                    let street = tags.get("addr:street").and_then(|v| v.as_str()).unwrap_or("");
                    let housenum = tags.get("addr:housenumber").and_then(|v| v.as_str()).unwrap_or("");
                    let addr = format!("{street} {housenum}").trim().to_string();
                    let nl_low = name.to_lowercase();
                    let is_halal_shop = nl_low.contains("halal")
                        || nl_low.contains("slager")
                        || nl_low.contains("marok")
                        || nl_low.contains("turk")
                        || nl_low.contains("tanger")
                        || nl_low.contains("bazar")
                        || tags.get("diet:halal").and_then(|v| v.as_str()) == Some("yes")
                        || shop_type == "butcher";

                    let dedup_key = format!("{}|{}", nl_low, addr.to_lowercase());
                    if !seen.insert(dedup_key) {
                        continue;
                    }
                    let maps_url = format!("https://www.google.com/maps/search/?api=1&query={el_lat:.5},{el_lon:.5}");
                    let deals_url = folder_link_for_store(name, &country_code).unwrap_or("");
                    stores.push(json!({
                        "name": name,
                        "shop_type": if shop_type == "butcher" { "Butcher / Halal" } else { "Supermarket" },
                        "is_halal_shop": is_halal_shop,
                        "address": addr,
                        "distance_km": (dist_km * 10.0).round() / 10.0,
                        "maps_url": maps_url,
                        "deals_url": deals_url,
                    }));
                }
            }
        }
    }

    stores.sort_by(|a, b| {
        let da = a.get("distance_km").and_then(|v| v.as_f64()).unwrap_or(99.0);
        let db = b.get("distance_km").and_then(|v| v.as_f64()).unwrap_or(99.0);
        da.partial_cmp(&db).unwrap_or(std::cmp::Ordering::Equal)
    });
    stores.truncate(28);

    Ok(json!({
        "ok": true,
        "location": display_name,
        "country_code": country_code,
        "count": stores.len(),
        "stores": stores,
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn filters_halal_and_classifies_fitness_foods() {
        assert!(!is_non_halal("ah scharrel kipfilet 500g"));
        assert!(!is_non_halal("melkunie magere kwark 500g"));
        assert!(is_non_halal("dirk varkenshaas 400g"));
        assert!(is_non_halal("gerookte spekblokjes"));
        assert!(is_non_halal("heineken pils 6-pack bier"));

        assert_eq!(classify_fitness_item("1 de Beste Roasted kipfilet"), Some(("Protein", 3)));
        assert_eq!(classify_fitness_item("Arla Skyr Naturel 450g"), Some(("Dairy & Eggs", 3)));
        assert_eq!(classify_fitness_item("Quaker Havermout 500g"), Some(("Carbs & Grains", 2)));
        assert_eq!(classify_fitness_item("Lay's Paprika Chips"), None);
    }
}
