/**
 * Source data for the fictional demo: what the public services and websites "answer".
 * Everything here is invented. Rules for changes:
 *  - domains end in .example (RFC 2606);
 *  - phones use Ofcom's reserved drama ranges: 01632 960000-960999 and 07700 900000-900999;
 *  - coordinates lie in the North Sea, so no real address is ever pointed at;
 *  - most records have little data, as in OpenStreetMap: about 4 in 10 list a website and 1 in 4 a phone.
 */

export const TOWN = "Quillmouth";
export const ZONE_QUERY = `${TOWN} (fictional town)`;
export const NICHE = "web development";
export const NOW = "2026-12-15T10:00:00Z";

const CENTER = { lat: 55.5, lon: 2.5 };

/** Nominatim answer for the zone. */
export const PLACE = {
  lat: String(CENTER.lat),
  lon: String(CENTER.lon),
  boundingbox: ["55.490", "55.510", "2.482", "2.518"],
  address: { country_code: "gb" },
};

const KIND = {
  dentist: { amenity: "dentist" },
  physio: { healthcare: "physiotherapist" },
  restaurant: { amenity: "restaurant" },
  lawyer: { office: "lawyer" },
  garage: { shop: "car_repair" },
  beauty: { shop: "beauty" },
  hair: { shop: "hairdresser" },
};

/** [kind, name, street, extra OSM tags] */
const LISTINGS = [
  ["dentist", "Quillmouth Dental Rooms", "4 Ropewalk Lane", { website: "https://quillmouthdental.example", phone: "01632 960101", opening_hours: "Mo-Fr 08:30-17:30" }],
  ["dentist", "Pellwick Dental Care", "18 Gannet Street", { phone: "01632 960102" }],
  ["dentist", "Brackenfold Smiles", "2 Tidewrack Row", { website: "https://brackenfoldsmiles.example" }],
  ["dentist", "Dentry Moss Dental", "31 Beacon Hill", {}],

  ["physio", "Tarnwick Physio Rooms", "9 Lantern Yard", { website: "https://tarnwickphysio.example", phone: "+44 1632 960111", email: "hello@tarnwickphysio.example" }],
  ["physio", "Ottervane Physiotherapy", "22 Beacon Hill", { website: "https://ottervanephysio.example" }],
  ["physio", "Hobblegate Physio", "5 Netmaker Close", {}],

  ["restaurant", "The Salted Quill", "1 Harbour Parade", { website: "https://thesaltedquill.example", phone: "01632 960121", opening_hours: "We-Su 12:00-22:00", cuisine: "seafood" }],
  ["restaurant", "Marrowfen Kitchen", "14 Gannet Street", { website: "http://marrowfenkitchen.example" }],
  ["restaurant", "Bistro Umberleaf", "7 Harbour Parade", { website: "https://bistroumberleaf.example", "contact:instagram": "bistroumberleaf.fictional" }],
  ["restaurant", "The Gannet & Ladle", "11 Harbour Parade", { cuisine: "british" }],
  ["restaurant", "Gannet & Ladle", "11 Harbour Parade", { phone: "01632 960124" }],
  ["restaurant", "Copperwhisk Grill", "3 Station Approach", { website: "https://copperwhiskgrill.example" }],
  ["restaurant", "Copperwhisk Grill", "40 Beacon Hill", {}],
  ["restaurant", "Copperwhisk Grill", "8 Saltpan Road", {}],
  ["restaurant", "Thistlepan", "26 Gannet Street", {}],
  ["restaurant", "Noodle Slipway", "2 Slipway Walk", { cuisine: "noodle" }],
  ["restaurant", "Saffron Cormorant", "33 Gannet Street", { phone: "01632 960126", cuisine: "indian" }],
  ["restaurant", "Tidewrack Fish Bar", "6 Tidewrack Row", {}],
  ["restaurant", "Umma Fennick's Table", "15 Saltpan Road", {}],
  ["restaurant", "The Drowned Lantern", "20 Lantern Yard", { disused: "yes" }],

  ["lawyer", "Vexmoor Hythe Solicitors", "10 Exchange Court", { website: "https://vexmoorhythe.example", phone: "01632 960131" }],
  ["lawyer", "Pennthorne Dask", "12 Exchange Court", { website: "https://pennthornedask.example" }],
  ["lawyer", "Quillmouth Legal Rooms", "3 Exchange Court", {}],

  ["garage", "Grindlewick Garage", "Unit 2 Saltpan Road", { website: "http://grindlewickgarage.example", phone: "01632 960141", opening_hours: "Mo-Fr 08:00-17:30; Sa 08:30-12:30" }],
  ["garage", "Slipway Motors Quillmouth", "19 Slipway Walk", { website: "https://slipwaymotors.example" }],
  ["garage", "Fennick Auto Repairs", "Unit 7 Saltpan Road", {}],
  ["garage", "Quillmouth Tyre & Brake", null, {}],
  ["garage", "Tabb & Orrin Motor Works", "1 Kiln Track", {}],

  ["beauty", "Ferrowe Skin Studio", "16 Lantern Yard", { website: "https://ferroweskin.example" }],
  ["beauty", "Quillmouth Nail Room", "24 Gannet Street", { website: "https://www.facebook.com/quillmouthnailroom.fictional" }],
  ["beauty", "Lashwick & Co", "8 Lantern Yard", { "contact:instagram": "lashwickandco.fictional" }],
  ["beauty", "Ferndrake Beauty", "13 Netmaker Close", {}],
  ["hair", "Velvet Gannet Hair", "5 Gannet Street", { website: "https://velvetgannet.example", phone: "01632 960151" }],
  ["hair", "The Snippet Yard", "21 Lantern Yard", { website: "https://thesnippetyard.example" }],
  ["hair", "Comb & Lather", "29 Gannet Street", {}],
  ["hair", "Obbin's Barbershop", "17 Station Approach", { opening_hours: "Tu-Sa 09:00-18:00" }],
  ["hair", "Bramblecut", null, {}],
];

/** Two map entries for the same restaurant, a few metres apart: the pipeline should merge them. */
const SAME_SPOT = { "Gannet & Ladle": "The Gannet & Ladle" };

function position(index) {
  // Spread over the town on a fixed 7-column grid, about 180 m apart
  return {
    lat: Number((55.4935 + Math.floor(index / 7) * 0.0021).toFixed(6)),
    lon: Number((2.4865 + (index % 7) * 0.0036).toFixed(6)),
  };
}

export const OSM_ELEMENTS = LISTINGS.map(([kind, name, address, extra], index) => {
  const twin = LISTINGS.findIndex((l) => l[1] === SAME_SPOT[name]);
  const spot = position(twin >= 0 ? twin : index);
  if (twin >= 0) spot.lat = Number((spot.lat + 0.0001).toFixed(6));
  const [, number, street] = address?.match(/^((?:Unit )?\d+) (.+)$/) ?? [];
  return {
    type: "node",
    id: 1000 + index,
    ...spot,
    tags: {
      name,
      ...KIND[kind],
      ...(street ? { "addr:street": street, "addr:housenumber": number, "addr:city": TOWN } : {}),
      ...extra,
    },
  };
});

/** A small-business page. Leaving an option out leaves that element out of the HTML. */
function page({ title, h1, text, description, mobile = true, head = "", contact = "", legal = true, cssKb = 14 }) {
  const css = ".row{display:flex;flex-wrap:wrap}.col{padding:12px;margin:0 auto}\n".repeat(Math.round((cssKb * 1024) / 66));
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>${title}</title>
${mobile ? '<meta name="viewport" content="width=device-width, initial-scale=1">' : ""}
${description ? `<meta name="description" content="${description}">` : ""}
${head}
<style>${css}</style>
</head>
<body>
${h1 ? `<h1>${h1}</h1>` : ""}
<p>${text}</p>
${contact}
<footer>${title}, ${TOWN}. ${legal ? '<a href="/privacy">Privacy policy</a>' : ""}</footer>
</body>
</html>`;
}

const ENQUIRY_FORM =
  '<form action="/enquiry" method="post"><input name="name"><input name="email" type="email"><textarea name="message"></textarea><button>Send</button></form>';
const WORDPRESS = '<link rel="stylesheet" href="/wp-content/themes/site/style.css">';
const GA4 = '<script async src="https://www.googletagmanager.com/gtag/js?id=G-0000000000"></script>';

const html = (body, ttfbMs = 320) => ({ status: 200, body, ttfbMs });

/** Website answers by hostname. A listed website that is missing here does not resolve in DNS. */
export const SITES = {
  // Modern and complete: little to sell here
  "quillmouthdental.example": html(
    page({
      title: "Quillmouth Dental Rooms | Family dentist",
      h1: "Gentle family dentistry by the harbour",
      description: "Check-ups, hygiene and emergency appointments in Quillmouth. Book online in a minute.",
      text: "New patients welcome. We offer check-ups, hygiene visits, fillings and same-day emergency slots.",
      head: `${GA4}<script type="application/ld+json">{"@type":"Dentist","name":"Quillmouth Dental Rooms"}</script>`,
      contact: `<a href="tel:+441632960101">Call us</a> <a href="https://wa.me/447700900101">WhatsApp</a> <a href="https://calendly.com/quillmouth-dental-fictional/visit">Book a visit</a> <a href="mailto:reception@quillmouthdental.example">Email</a>${ENQUIRY_FORM}`,
      cssKb: 38,
    }),
    210
  ),
  "tarnwickphysio.example": html(
    page({
      title: "Tarnwick Physio Rooms",
      h1: "Get moving again",
      description: "Sports injuries, back pain and post-surgery rehabilitation with chartered physiotherapists.",
      text: "Half-hour and one-hour sessions, home exercise plans, and evening appointments on Tuesdays.",
      head: WORDPRESS,
      contact: `<a href="tel:+441632960111">01632 960111</a> <a href="https://calendly.com/tarnwick-fictional/first-session">Book online</a>${ENQUIRY_FORM}`,
      cssKb: 45,
    }),
    540
  ),

  // Working sites with some gaps
  "thesaltedquill.example": html(
    page({
      title: "The Salted Quill | Seafood on the quay",
      h1: "Seafood on the quay",
      description: "Day-boat fish, oysters and a short wine list, right on Harbour Parade in Quillmouth.",
      text: "The menu changes with the morning catch. Lunch from midday, dinner until ten, closed Mondays and Tuesdays.",
      contact:
        '<a href="tel:+441632960121">Call to reserve</a> <a href="https://www.instagram.com/thesaltedquill.fictional/">Instagram</a>',
      cssKb: 30,
    }),
    410
  ),
  "vexmoorhythe.example": html(
    page({
      title: "Vexmoor Hythe Solicitors",
      h1: "Clear advice on property, wills and family law",
      description: "Solicitors in Quillmouth for conveyancing, wills, probate and family matters. Fixed fees available.",
      text: "Our three solicitors handle house moves, wills, probate and separation. First calls are free of charge.",
      head: WORDPRESS + GA4,
      contact: `<a href="tel:+441632960131">01632 960131</a> <a href="mailto:office@vexmoorhythe.example">Email the office</a>${ENQUIRY_FORM}`,
      cssKb: 52,
    }),
    760
  ),
  "ferroweskin.example": html(
    page({
      title: "Ferrowe Skin Studio",
      h1: "Facials and skin treatments",
      text: "Treatments are tailored after a short consultation. Gift cards are available at the studio.",
      contact: '<a href="https://www.instagram.com/ferroweskin.fictional/">See our work</a>',
      cssKb: 24,
    }),
    480
  ),
  "velvetgannet.example": html(
    page({
      title: "Velvet Gannet Hair",
      h1: "Cuts, colour and good coffee",
      text: "Drop in or phone for an appointment. Student discount from Tuesday to Thursday, before four in the afternoon.",
      head: `${WORDPRESS}<script>fbq("init","0000000000")</script>`,
      contact: '<a href="tel:+441632960151">01632 960151</a>',
      legal: false,
      cssKb: 33,
    }),
    1150
  ),
  "copperwhiskgrill.example": html(
    page({
      title: "Copperwhisk Grill | Three restaurants in Quillmouth",
      h1: "Fire-grilled plates in three places",
      description: "Burgers, skewers and sharing plates at Station Approach, Beacon Hill and Saltpan Road.",
      text: "Order at the table, take away, or bring the whole team. Every branch opens daily from eleven.",
      head: `${GA4}<script>fbq('init','000000000000000');</script>`,
      contact: `<a href="https://www.opentable.co.uk/r/copperwhisk-grill-fictional">Reserve</a>${ENQUIRY_FORM}`,
      cssKb: 60,
    }),
    290
  ),

  // Old sites: no mobile layout, no form, some without HTTPS
  "marrowfenkitchen.example": html(
    page({
      title: "Marrowfen Kitchen - Home",
      text: "Welcome to our website. Homemade pies, Sunday roasts and daily specials. Please ring the restaurant for a table or ask at the bar.",
      mobile: false,
      legal: false,
      cssKb: 6,
    }),
    1320
  ),
  "grindlewickgarage.example": html(
    page({
      title: "Grindlewick Garage",
      text: "Servicing, MOT preparation, clutches, brakes and exhausts for all makes. Established family garage on Saltpan Road. Phone 01632 960141.",
      mobile: false,
      legal: false,
      cssKb: 4,
    }),
    2240
  ),
  "pennthornedask.example": html(
    page({
      title: "Pennthorne Dask",
      h1: "Pennthorne Dask",
      text: "Commercial leases, employment contracts and disputes. Our office is open on weekdays. Visitors are seen by appointment only.",
      mobile: false,
      cssKb: 9,
    }),
    890
  ),

  // Cases without a score
  "ottervanephysio.example": { status: 403, body: "Forbidden", ttfbMs: 90 },
  "slipwaymotors.example": html(
    "<!doctype html><html><head><title>Just a moment...</title></head><body><p>Verify you are human to continue.</p></body></html>",
    120
  ),

  // Parked domain
  "brackenfoldsmiles.example": html(
    "<!doctype html><html><head><title>brackenfoldsmiles.example</title></head><body><h1>This domain is for sale</h1><p>Make an offer to the owner.</p></body></html>",
    180
  ),
  // bistroumberleaf.example and thesnippetyard.example are left out on purpose: expired domains
};

/** Answers from the free APIs. */
export const HOLIDAYS = [
  { date: "2026-12-25", localName: "Christmas Day", name: "Christmas Day", global: true, types: ["Public"] },
  { date: "2026-12-28", localName: "Boxing Day", name: "St. Stephen's Day", global: true, types: ["Public"] },
];
export const ARCHIVED = { "thesnippetyard.example/": "20240611090000" };
