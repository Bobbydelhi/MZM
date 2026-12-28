import crypto from "node:crypto";
import path from "node:path";
import type { MzmEnvConfig } from "./config.js";
import { geocodeWithPhoton } from "./free-apis.js";
import { writeJson, writeJsonl } from "./fs-bridge.js";
import { classifyNiche } from "./niche.js";
import type { GridQuery, NicheType, RunMode, SearchPlan } from "./types.js";
import {
  assertSafePublicUrl,
  connectionHint,
  fetchWithTimeout,
  haversineMeters,
  isoNow,
  isWhatsappContactUrl,
  readBodyWithLimit,
  safeHost,
  sanitizeUrlForLog,
  slugifyZoneId,
} from "./utils.js";

const DEFAULT_CATEGORIES_BY_LANG: Record<string, string[]> = {
  es: ["clínica dental", "fisioterapia", "estética", "taller mecánico", "restaurante", "abogado"],
  en: ["dental clinic", "physiotherapy", "beauty salon", "auto repair", "restaurant", "lawyer"],
  pt: ["clínica dentária", "fisioterapia", "salão de beleza", "oficina mecânica", "restaurante", "advogado"],
  fr: ["dentiste", "kinésithérapeute", "institut de beauté", "garage automobile", "restaurant", "avocat"],
};

/**
 * Added to the default categories of a deep run on OpenStreetMap, where each one costs a single
 * request. Paid sources charge per category and grid cell, so they keep the short list.
 */
const DEEP_CATEGORIES_BY_LANG: Record<string, string[]> = {
  es: ["farmacia", "cafetería", "médico", "hotel", "inmobiliaria", "gimnasio"],
  en: ["pharmacy", "coffee shop", "doctor", "hotel", "real estate", "gym"],
  pt: ["farmácia", "cafetaria", "médico", "hotel", "imobiliária", "ginásio"],
  fr: ["pharmacie", "café", "médecin", "hôtel", "agence immobilière", "salle de sport"],
};

const SHORT_TOKEN_WHITELIST = new Set(["bar", "pub", "spa", "gym"]);

const PHYSIO_TAGS = [
  '["healthcare"="physiotherapist"]',
  '["healthcare"="rehabilitation"]',
  '["healthcare:speciality"~"physiotherap|kinesither",i]',
];
const LAWYER_TAGS = ['["office"="lawyer"]', '["office"="solicitor"]'];
const PSYCHOLOGY_TAGS = ['["healthcare"="psychotherapist"]', '["healthcare:speciality"~"psycholog|psychother",i]'];

const RENOVATION_TAGS = [
  '["craft"~"^(builder|tiler|plasterer|floorer|parquet_layer)$"]',
  '["office"="construction_company"]',
  '["shop"~"^(trade|kitchen|bathroom_furnishing|yes)$"]["name"~"reformas",i]',
  '["office"~"^(yes|company)$"]["name"~"reformas",i]',
];

const SYNONYM_MAP: Record<string, { terms: string[]; osmTags: string[] }> = {
  dental: {
    terms: ["clínica dental", "dentista", "odontología", "ortodoncia"],
    osmTags: ['["amenity"="dentist"]'],
  },
  dentista: {
    terms: ["dentista", "clínica dental", "odontología"],
    osmTags: ['["amenity"="dentist"]'],
  },
  clinica_dental: {
    terms: ["clínica dental", "dentista", "odontología"],
    osmTags: ['["amenity"="dentist"]'],
  },
  dentist: {
    terms: ["dentist", "dental clinic", "orthodontist"],
    osmTags: ['["amenity"="dentist"]'],
  },
  odontologia: {
    terms: ["odontología", "clínica dental", "dentista"],
    osmTags: ['["amenity"="dentist"]'],
  },
  ortodoncia: {
    terms: ["ortodoncia", "clínica dental", "dentista"],
    osmTags: ['["amenity"="dentist"]'],
  },
  fisio: {
    terms: ["fisioterapia", "clínica de fisioterapia", "osteopatía"],
    osmTags: PHYSIO_TAGS,
  },
  fisioterapia: {
    terms: ["fisioterapia", "fisioterapeuta", "clínica de fisioterapia", "osteopatía"],
    osmTags: PHYSIO_TAGS,
  },
  fisioterapeuta: {
    terms: ["fisioterapeuta", "fisioterapia", "osteopatía"],
    osmTags: PHYSIO_TAGS,
  },
  physiotherapy: {
    terms: ["physiotherapy", "physical therapy", "osteopathy"],
    osmTags: PHYSIO_TAGS,
  },
  restaurante: {
    terms: ["restaurante", "gastronomía", "bar restaurante"],
    osmTags: ['["amenity"="restaurant"]'],
  },
  restaurantes: {
    terms: ["restaurante", "gastronomía", "bar restaurante"],
    osmTags: ['["amenity"="restaurant"]'],
  },
  restaurant: {
    terms: ["restaurant", "dining", "bistro"],
    osmTags: ['["amenity"="restaurant"]'],
  },
  cafe: {
    terms: ["cafetería", "coffee shop", "café de especialidad"],
    osmTags: ['["amenity"="cafe"]'],
  },
  cafeteria: {
    terms: ["cafetería", "coffee shop", "café de especialidad"],
    osmTags: ['["amenity"="cafe"]'],
  },
  coffee_shop: {
    terms: ["coffee shop", "café", "cafetería"],
    osmTags: ['["amenity"="cafe"]'],
  },
  hotel: {
    terms: ["hotel", "boutique hotel", "alojamiento"],
    osmTags: ['["tourism"="hotel"]'],
  },
  hoteles: {
    terms: ["hotel", "boutique hotel", "alojamiento"],
    osmTags: ['["tourism"="hotel"]'],
  },
  bar: {
    terms: ["bar", "pub", "taberna", "coctelería"],
    osmTags: ['["amenity"="bar"]', '["amenity"="pub"]'],
  },
  pub: {
    terms: ["pub", "bar", "cervecería"],
    osmTags: ['["amenity"="pub"]', '["amenity"="bar"]'],
  },
  optica: {
    terms: ["óptica", "centro óptico", "optometrista"],
    osmTags: ['["shop"="optician"]'],
  },
  taller_de_costura: {
    terms: ["taller de costura", "modista", "arreglos de ropa"],
    osmTags: ['["craft"="dressmaker"]', '["craft"="tailor"]', '["shop"="tailor"]'],
  },
  taller_de_ceramica: {
    terms: ["taller de cerámica", "alfarería"],
    osmTags: ['["craft"="pottery"]', '["shop"="pottery"]'],
  },
  taller_de_bicicletas: {
    terms: ["taller de bicicletas", "tienda de bicicletas"],
    osmTags: ['["shop"="bicycle"]'],
  },
  taller_de_motos: {
    terms: ["taller de motos", "mecánico de motos"],
    osmTags: ['["shop"="motorcycle_repair"]', '["shop"="motorcycle"]'],
  },
  taller: {
    terms: ["taller mecánico", "reparación de coches", "mecánico"],
    osmTags: ['["shop"="car_repair"]'],
  },
  taller_mecanico: {
    terms: ["taller mecánico", "reparación de coches", "mecánico"],
    osmTags: ['["shop"="car_repair"]'],
  },
  auto_repair: {
    terms: ["auto repair", "mechanic", "car service"],
    osmTags: ['["shop"="car_repair"]'],
  },
  mecanico: {
    terms: ["mecánico", "taller mecánico"],
    osmTags: ['["shop"="car_repair"]'],
  },
  estetica: {
    terms: ["clínica estética", "centro de estética", "salón de belleza"],
    osmTags: ['["shop"="beauty"]', '["shop"="hairdresser"]'],
  },
  salon_de_belleza: {
    terms: ["salón de belleza", "centro de estética", "peluquería"],
    osmTags: ['["shop"="beauty"]', '["shop"="hairdresser"]'],
  },
  beauty_salon: {
    terms: ["beauty salon", "aesthetic clinic", "hair salon"],
    osmTags: ['["shop"="beauty"]', '["shop"="hairdresser"]'],
  },
  spa: {
    terms: ["spa", "centro de bienestar", "masajes"],
    osmTags: ['["leisure"="spa"]', '["shop"="beauty"]', '["shop"="massage"]'],
  },
  peluqueria: {
    terms: ["peluquería", "salón de belleza", "barbería"],
    osmTags: ['["shop"="hairdresser"]'],
  },
  abogado: {
    terms: ["abogado", "despacho de abogados", "asesoría legal"],
    osmTags: LAWYER_TAGS,
  },
  abogados: {
    terms: ["abogados", "despacho de abogados", "asesoría legal"],
    osmTags: LAWYER_TAGS,
  },
  lawyer: {
    terms: ["lawyer", "law firm", "attorney"],
    osmTags: LAWYER_TAGS,
  },
  gimnasio: {
    terms: ["gimnasio", "centro fitness", "entrenamiento personal"],
    osmTags: ['["leisure"="fitness_centre"]'],
  },
  gym: {
    terms: ["gym", "fitness center", "personal training"],
    osmTags: ['["leisure"="fitness_centre"]'],
  },
  inmobiliaria: {
    terms: ["inmobiliaria", "agencia inmobiliaria"],
    osmTags: ['["office"="estate_agent"]'],
  },
  real_estate: {
    terms: ["real estate agency", "realtor"],
    osmTags: ['["office"="estate_agent"]'],
  },
  veterinaria: {
    terms: ["clínica veterinaria", "veterinario"],
    osmTags: ['["amenity"="veterinary"]'],
  },
  farmacia: {
    terms: ["farmacia"],
    osmTags: ['["amenity"="pharmacy"]'],
  },
  psicologo: {
    terms: ["psicólogo", "clínica de psicología"],
    osmTags: PSYCHOLOGY_TAGS,
  },
  barberia: {
    terms: ["barbería", "peluquería"],
    osmTags: ['["shop"="hairdresser"]'],
  },
  reforma: {
    terms: ["reformas", "construcción", "contratista"],
    osmTags: RENOVATION_TAGS,
  },
  reformas: {
    terms: ["reformas", "construcción", "contratista"],
    osmTags: RENOVATION_TAGS,
  },
  electricista: {
    terms: ["electricista", "instalaciones eléctricas"],
    osmTags: ['["craft"="electrician"]'],
  },
  fontanero: {
    terms: ["fontanero", "fontanería"],
    osmTags: ['["craft"="plumber"]'],
  },
  plumber: {
    terms: ["plumber", "plumbing"],
    osmTags: ['["craft"="plumber"]'],
  },
  electrician: {
    terms: ["electrician"],
    osmTags: ['["craft"="electrician"]'],
  },
  veterinary: {
    terms: ["veterinary", "vet clinic"],
    osmTags: ['["amenity"="veterinary"]'],
  },
  veterinarian: {
    terms: ["veterinarian", "vet clinic"],
    osmTags: ['["amenity"="veterinary"]'],
  },
  hairdresser: {
    terms: ["hairdresser", "hair salon"],
    osmTags: ['["shop"="hairdresser"]'],
  },
  hair_salon: {
    terms: ["hair salon", "hairdresser"],
    osmTags: ['["shop"="hairdresser"]'],
  },
  barber: {
    terms: ["barber", "barbershop"],
    osmTags: ['["shop"="hairdresser"]["name"~"barber",i]', '["shop"="hairdresser"]["hairdresser"="barber"]'],
  },
  pharmacy: {
    terms: ["pharmacy", "chemist"],
    osmTags: ['["amenity"="pharmacy"]'],
  },
  psychologist: {
    terms: ["psychologist"],
    osmTags: PSYCHOLOGY_TAGS,
  },
  optician: {
    terms: ["optician"],
    osmTags: ['["shop"="optician"]'],
  },
  panaderia: {
    terms: ["panadería"],
    osmTags: ['["shop"="bakery"]'],
  },
  floristeria: {
    terms: ["floristería"],
    osmTags: ['["shop"="florist"]'],
  },
  libreria: {
    terms: ["librería"],
    osmTags: ['["shop"="books"]'],
  },
  bookshop: {
    terms: ["bookshop", "bookstore"],
    osmTags: ['["shop"="books"]'],
  },
};

/**
 * Trades people type in several languages, and how OpenStreetMap tags them. Names are written as
 * `normalizeKey` returns them. They match the whole category or a run of whole words inside it
 * ("fotógrafo de bodas"), except those ending in "!", which are too ambiguous for that.
 */
const TRADES: Array<[names: string, osmTags: string[]]> = [
  ["kinesitherapeute kinesitherapie kine physiotherapeute physiotherapist physical_therapist physical_therapy fisioterapista physiotherapie", PHYSIO_TAGS],
  ["solicitor attorney law_firm avocat advogado rechtsanwalt avvocato", LAWYER_TAGS],
  ["psychologue psicologa psicologia psicoterapeuta psychotherapist psychotherapeut psychologe psicologo therapist! counselor! counsellor!", PSYCHOLOGY_TAGS],
  [
    "medical_clinic medical_center medical_centre medical_practice medical_office health_clinic health_centre health_center walk_in_clinic doctor! doctor_s_office physician general_practitioner family_doctor medico! medica! clinica_medica centro_medico consultorio_medico consulta_medica medecin medecin_generaliste cabinet_medical centre_medical clinique! clinique_medicale docteur arzt arztpraxis hausarzt clinica_geral",
    ['["amenity"="doctors"]', '["amenity"="clinic"]', '["healthcare"~"^(doctor|clinic)$"]', '["office"="physician"]'],
  ],
  ["osteopath osteopathe osteopata osteopatia osteopathy osteopathie", ['["healthcare:speciality"~"osteopath",i]', '["healthcare"]["name"~"oste[oó]pat",i]']],
  ["dentista_infantil dentiste chirurgien_dentiste cabinet_dentaire clinique_dentaire zahnarzt", ['["amenity"="dentist"]']],
  ["garage! garage_automobile garagiste mechanic! mecanicien oficina_mecanica autowerkstatt autofficina car_repair mot_garage", ['["shop"="car_repair"]']],
  ["institut_de_beaute salao_de_beleza kosmetikstudio centro_estetico beautician", ['["shop"="beauty"]']],
  ["nail_salon nail_bar manicura unas! salon_de_unas onglerie nagelstudio", ['["shop"="beauty"]["beauty"~"nails"]', '["shop"="beauty"]["name"~"nail|uñas|ongle|nägel",i]']],
  ["coiffeur coiffure salon_de_coiffure cabeleireiro friseur parrucchiere", ['["shop"="hairdresser"]']],
  ["barbershop barbier barbearia barbiere barberos", ['["shop"="hairdresser"]["name"~"barb",i]', '["shop"="hairdresser"]["hairdresser"="barber"]']],
  ["peluqueria_canina dog_groomer dog_grooming pet_groomer pet_grooming toilettage", ['["shop"="pet_grooming"]']],
  ["estate_agent estate_agency letting_agent realtor agence_immobiliere agent_immobilier imobiliaria immobilienmakler immobiliare", ['["office"="estate_agent"]', '["shop"="estate_agent"]']],
  ["accountant accounting bookkeeper bookkeeping tax_advisor asesoria! asesoria_fiscal asesoria_contable asesor_fiscal gestoria contable! contador comptable expert_comptable contabilista steuerberater commercialista", ['["office"="accountant"]', '["office"="tax_advisor"]']],
  ["insurance! insurance_agency insurance_agent insurance_broker seguros! correduria_de_seguros agencia_de_seguros corredor_de_seguros assurance! assurances! courtier_en_assurance versicherung! assicurazioni!", ['["office"="insurance"]']],
  ["architect arquitecto arquitecta estudio_de_arquitectura architecte arquiteto architekt architetto", ['["office"="architect"]']],
  ["notary notaria notario notaire notar", ['["office"="notary"]']],
  ["travel_agency travel_agent agencia_de_viajes agence_de_voyage agence_de_voyages reisebuero reiseburo agenzia_viaggi", ['["shop"="travel_agency"]', '["office"="travel_agent"]']],
  ["photographer photography_studio fotografo fotografa estudio_fotografico estudio_de_fotografia photographe fotograf", ['["craft"="photographer"]', '["shop"="photo"]', '["shop"="photo_studio"]', '["amenity"="studio"]["studio"="photography"]']],
  ["guest_house bed_and_breakfast b_b hostal hostales pension! chambre_d_hotes affittacamere", ['["tourism"="guest_house"]', '["tourism"="hostel"]["name"~"hostal|pensi[oó]n",i]', '["tourism"="hotel"]["name"~"hostal|pensi[oó]n|guest ?house|b ?& ?b",i]']],
  ["motel", ['["tourism"="motel"]']],
  ["locksmith cerrajero cerrajeria serrurier schlusseldienst fabbro! chaveiro", ['["craft"="locksmith"]', '["shop"="locksmith"]']],
  ["carpenter joiner carpintero carpinteria menuisier menuiserie ebeniste carpinteiro tischler schreiner falegname", ['["craft"="carpenter"]', '["craft"="joiner"]', '["craft"="cabinet_maker"]']],
  ["roofer roofing roofing_contractor couvreur dachdecker tejados!", ['["craft"="roofer"]']],
  ["painter! painter_and_decorator painting_contractor decorator! pintor! pintores! peintre_en_batiment malerbetrieb imbianchino", ['["craft"="painter"]', '["craft"="decorator"]']],
  ["builder! builders! building_contractor general_contractor construction_company empresa_de_construccion constructora entreprise_de_construction bauunternehmen impresa_edile", ['["craft"="builder"]', '["office"="construction_company"]']],
  ["plombier plomberie encanador canalizador klempner idraulico plumbing", ['["craft"="plumber"]']],
  ["electricien eletricista elektriker elettricista electrical_contractor", ['["craft"="electrician"]']],
  ["hvac heating_engineer air_conditioning aire_acondicionado climatizacion calefaccion chauffagiste climatisation", ['["craft"="hvac"]', '["craft"="heating_engineer"]']],
  ["landscaper landscaping gardener jardinero jardineria paysagiste jardineiro gartner giardiniere", ['["craft"="gardener"]', '["craft"="landscaper"]']],
  ["cleaning_company cleaning_service empresa_de_limpieza limpieza! entreprise_de_nettoyage", ['["craft"="cleaning"]', '["office"="cleaning"]']],
  ["dry_cleaner dry_cleaning laundry! laundrette tintoreria lavanderia pressing! blanchisserie lavandaria wascherei", ['["shop"="dry_cleaning"]', '["shop"="laundry"]']],
  ["podologo podologa podologia clinica_podologica podiatrist chiropodist podologue", ['["healthcare"="podiatrist"]', '["amenity"="podiatrist"]', '["healthcare:speciality"~"podiatr|podolog",i]']],
  ["chiropractor quiropractico quiropractica chiropracteur chiropraktiker chiropratico", ['["healthcare"="chiropractor"]', '["healthcare:speciality"~"chiropract",i]']],
  ["massage! massage_therapist massage_therapy masajes! masajista", ['["shop"="massage"]', '["healthcare:speciality"~"massage",i]']],
  ["driving_school autoescuela auto_ecole autoescola fahrschule autoscuola", ['["amenity"="driving_school"]']],
  ["language_school academia_de_idiomas academia_de_ingles escuela_de_idiomas ecole_de_langues escola_de_linguas sprachschule", ['["amenity"="language_school"]']],
  ["jeweller jeweler jewellery jewelry joyeria joyero bijouterie bijoutier joalheria joalharia juwelier gioielleria", ['["shop"="jewelry"]', '["craft"="jeweller"]']],
  ["bakery boulangerie padaria backerei panificio panetteria", ['["shop"="bakery"]']],
  ["florist flower_shop fleuriste floreria florista floricultura blumenladen fiorista fioraio", ['["shop"="florist"]']],
  ["opticien oculista! optiker ottico eye_clinic!", ['["shop"="optician"]']],
  ["pharmacie pharmacies farmacie parapharmacie drugstore apotheke chemist!", ['["amenity"="pharmacy"]']],
  ["veterinario veterinaire tierarzt vet_clinic vet!", ['["amenity"="veterinary"]']],
  ["coffee_house coffeehouse salon_de_the tea_room cafes", ['["amenity"="cafe"]']],
  ["gite! chambres_d_hotes maison_d_hotes riad!", ['["tourism"="guest_house"]']],
  ["restaurante_familiar brasserie bistro bistrot trattoria ristorante pizzeria", ['["amenity"="restaurant"]']],
  ["salle_de_sport fitness_center fitness_centre fitness_studio academia_de_ginastica ginasio palestra", ['["leisure"="fitness_centre"]']],
  ["librairie bookstore livraria buchhandlung libreria!", ['["shop"="books"]']],
  ["boucherie carniceria butcher acougue metzgerei macelleria", ['["shop"="butcher"]']],
  ["supermarket supermercado supermarche supermarkt", ['["shop"="supermarket"]']],
  ["quincaillerie ferreteria hardware_store ferragens", ['["shop"="hardware"]', '["shop"="doityourself"]']],
  ["takeaway takeout fast_food comida_rapida comida_para_llevar", ['["amenity"="fast_food"]']],
  ["tattoo tattoo_studio estudio_de_tatuajes tatuador tatuajes tatoueur salon_de_tatouage", ['["shop"="tattoo"]']],
  ["caterer catering traiteur", ['["craft"="caterer"]']],
  ["furniture_store furniture_shop muebles! tienda_de_muebles mueblerias muebleria magasin_de_meubles", ['["shop"="furniture"]']],
  ["pet_shop pet_store tienda_de_mascotas tienda_de_animales animalerie", ['["shop"="pet"]']],
  ["clothing_store clothes_shop boutique! tienda_de_ropa magasin_de_vetements", ['["shop"="clothes"]']],
];

const TRADE_TAGS = new Map(
  TRADES.flatMap(([names, osmTags]) =>
    names.split(" ").map((n) => [n.replace("!", ""), { osmTags, wholeOnly: n.endsWith("!") }] as const)
  )
);
/** Longest first, so that "peluquería canina" is not read as a hairdresser. */
const TRADE_PHRASES = [...TRADE_TAGS.keys()]
  .filter((name) => !TRADE_TAGS.get(name)!.wholeOnly)
  .sort((a, b) => b.length - a.length);

function tradeTags(key: string): string[] | undefined {
  const singular = [key, key.replace(/s$/, ""), key.replace(/es$/, "")].find((k) => TRADE_TAGS.has(k));
  const name = singular ?? TRADE_PHRASES.find((p) => new RegExp(`_${p}(?:e?s)?_`).test(`_${key}_`));
  return name === undefined ? undefined : TRADE_TAGS.get(name)!.osmTags;
}

const COUNTRY_TO_LOCALE: Record<string, string> = {
  ES: "es-ES",
  MX: "es-MX",
  CO: "es-CO",
  AR: "es-AR",
  CL: "es-CL",
  PE: "es-PE",
  EC: "es-EC",
  UY: "es-UY",
  US: "en-US",
  GB: "en-GB",
  CA: "en-CA",
  AU: "en-AU",
  IE: "en-IE",
  FR: "fr-FR",
  BE: "fr-BE",
  DE: "de-DE",
  AT: "de-AT",
  CH: "de-CH",
  IT: "it-IT",
  PT: "pt-PT",
  BR: "pt-BR",
  NL: "nl-NL",
  JP: "ja-JP",
  MA: "fr-MA",
  DZ: "fr-DZ",
  TN: "fr-TN",
  SN: "fr-SN",
  CI: "fr-CI",
  LU: "fr-LU",
  VE: "es-VE",
  BO: "es-BO",
  PY: "es-PY",
  CR: "es-CR",
  PA: "es-PA",
  GT: "es-GT",
  HN: "es-HN",
  SV: "es-SV",
  NI: "es-NI",
  DO: "es-DO",
  PR: "es-PR",
  CU: "es-CU",
  AO: "pt-AO",
  MZ: "pt-MZ",
  NZ: "en-NZ",
  ZA: "en-ZA",
  IN: "en-IN",
  GR: "el-GR",
  PL: "pl-PL",
  SE: "sv-SE",
  DK: "da-DK",
  FI: "fi-FI",
  CZ: "cs-CZ",
  RO: "ro-RO",
  HU: "hu-HU",
  TR: "tr-TR",
};

function normalizeKey(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

function localizedQuery(category: string, zoneQuery: string, locale: string): string {
  const lang = locale.split("-")[0].toLowerCase();
  if (lang === "es") return `${category} en ${zoneQuery}`;
  if (lang === "en" || lang === "de" || lang === "it" || lang === "nl") {
    return `${category} in ${zoneQuery}`;
  }
  if (lang === "pt") return `${category} em ${zoneQuery}`;
  if (lang === "fr") return `${category} à ${zoneQuery}`;
  return `${category} ${zoneQuery}`;
}

/** "Taller" alone means a garage, but it is any workshop when qualified: the other words decide. */
const WORKSHOP_KINDS: Array<[RegExp, string]> = [
  [/_(?:costura|confeccion|modista|sastreria)_/, "taller_de_costura"],
  [/_(?:ceramica|alfareria)_/, "taller_de_ceramica"],
  [/_(?:bicis?|bicicletas?)_/, "taller_de_bicicletas"],
  [/_(?:coches?|carros?|automovil(?:es)?|chapa)_/, "taller"],
  [/_(?:motos?|motocicletas?)_/, "taller_de_motos"],
  [/_(?:mecanic[oa]s?|autos?|automotriz|automocion|vehiculos?|neumaticos)_/, "taller"],
];

const OSM_TYPE_KEYS = ["shop", "craft", "office", "amenity", "leisure", "tourism", "healthcare"];
/** Streets, squares and bus stops are often named after a trade ("Calle del Pintor"). */
const HAS_BUSINESS_TYPE = `[~"^(${OSM_TYPE_KEYS.join("|")})$"~"."]`;
/** Places with one of those keys that nobody sells to. */
const NOT_A_BUSINESS: Record<string, RegExp> = {
  amenity:
    /^(?:place_of_worship|townhall|public_building|police|fire_station|courthouse|library|post_box|parking.*|bus_station|taxi|bicycle_parking|bench|fountain|toilets|shelter|recycling|drinking_water|grave_yard|charging_station|atm|vending_machine|clock)$/,
  office: /^(?:government|diplomatic|political_party)$/,
  tourism: /^(?:artwork|attraction|viewpoint|information|picnic_site)$/,
  leisure: /^(?:park|garden|pitch|playground|nature_reserve|track|outdoor_seating)$/,
};

/** Whether something found by its name is a business at all. */
function isBusinessElement(tags: Record<string, string>): boolean {
  return OSM_TYPE_KEYS.some((k) => tags[k] && !NOT_A_BUSINESS[k]?.test(tags[k]));
}
const NAME_FILLERS = new Set(["de", "del", "la", "el", "los", "las", "y", "and", "of", "the", "shop", "store", "tienda"]);
const ACCENTED: Record<string, string> = {
  a: "[aáàâäã]",
  e: "[eéèêë]",
  i: "[iíìîï]",
  o: "[oóòôöõ]",
  u: "[uúùûü]",
  n: "[nñ]",
  c: "[cç]",
};

/** Overpass filter for names with every meaningful word of the category, or "" if it has none. */
function nameFilterFor(key: string): string {
  return key
    .split("_")
    .filter((w) => w.length >= 3 && !NAME_FILLERS.has(w))
    .map((w) => `["name"~"${(w.length > 4 ? w.replace(/e?s$/, "") : w).replace(/[aeiounc]/g, (ch) => ACCENTED[ch])}",i]`)
    .join("");
}

/**
 * Tags for a category we have no mapping for: OSM values with that exact word ("florist") and places
 * whose name contains it. Returning few results is better than listing every shop in the area.
 */
function unknownCategoryTags(category: string, key: string): string[] {
  if (!key) {
    // No Latin letters: match the name as written. Anything but letters, digits and spaces is dropped.
    const raw = category.replace(/[^\p{L}\p{M}\p{N} ]/gu, "").trim();
    return raw ? [`["name"~"${raw}",i]${HAS_BUSINESS_TYPE}`] : [];
  }
  const singular = key.replace(/s$/, "");
  const nameFilter = nameFilterFor(key);
  return [...OSM_TYPE_KEYS.map((k) => `["${k}"~"^(${key}|${singular})$"]`), ...(nameFilter ? [nameFilter + HAS_BUSINESS_TYPE] : [])];
}

/**
 * Token-safe category expansion (prevents empty-string or substring false positives
 * like "autoescuela" matching "auto_repair" or "clínica" matching "clinica_dental").
 */
export function expandCategory(category: string): { terms: string[]; osmTags: string[] } {
  const key = normalizeKey(category);
  if (!key) {
    return {
      terms: [category.trim()].filter(Boolean),
      osmTags: unknownCategoryTags(category, key),
    };
  }
  // 1. Exact match first
  if (SYNONYM_MAP[key]) {
    return {
      terms: Array.from(new Set([category, ...SYNONYM_MAP[key].terms])),
      osmTags: SYNONYM_MAP[key].osmTags,
    };
  }
  const trade = tradeTags(key);
  if (trade) {
    // Many offices are only tagged as a company: there the name tells the trade
    const nameFilter = nameFilterFor(key);
    const vagueOffice = nameFilter && `["office"~"^(yes|company|consulting|financial|lawyer)$"]${nameFilter}`;
    return { terms: [category], osmTags: vagueOffice ? [...trade, vagueOffice] : trade };
  }
  const isWorkshop = /_taller(?:es)?_/.test(`_${key}_`);
  const workshopKind = isWorkshop ? WORKSHOP_KINDS.find(([kind]) => kind.test(`_${key}_`))?.[1] : undefined;
  if (workshopKind) {
    return {
      terms: Array.from(new Set([category, ...SYNONYM_MAP[workshopKind].terms])),
      osmTags: SYNONYM_MAP[workshopKind].osmTags,
    };
  }
  // 2. Whole-token match (only for tokens >= 4 chars or explicit 3-char whitelist)
  const keyTokens = new Set(key.split("_").filter(Boolean));
  for (const [pattern, data] of Object.entries(SYNONYM_MAP)) {
    if (pattern === "taller" && key !== "talleres") continue;
    const patternTokens = pattern.split("_").filter(Boolean);
    if (
      patternTokens.every(
        (pt) => (pt.length >= 4 || SHORT_TOKEN_WHITELIST.has(pt)) && keyTokens.has(pt)
      )
    ) {
      return {
        terms: Array.from(new Set([category, ...data.terms])),
        osmTags: data.osmTags,
      };
    }
  }
  // 3. Explicit multi-word phrase check
  if (key.includes("clinica_estetica") || key.includes("centro_de_estetica") || key.includes("estetica")) {
    return {
      terms: Array.from(new Set([category, ...SYNONYM_MAP.estetica.terms])),
      osmTags: SYNONYM_MAP.estetica.osmTags,
    };
  }
  if (key.includes("clinica_dental") || key.includes("dental") || key.includes("dentist")) {
    return {
      terms: Array.from(new Set([category, ...SYNONYM_MAP.dental.terms])),
      osmTags: SYNONYM_MAP.dental.osmTags,
    };
  }
  if (key.includes("fisioter") || key.includes("osteop")) {
    return {
      terms: Array.from(new Set([category, ...SYNONYM_MAP.fisioterapia.terms])),
      osmTags: SYNONYM_MAP.fisioterapia.osmTags,
    };
  }
  if (key.includes("clinica") || key.includes("medico") || key.includes("doctor")) {
    return {
      terms: [category, "clínica", "clinic"],
      osmTags: ['["amenity"="clinic"]', '["amenity"="doctors"]'],
    };
  }
  return {
    terms: [category],
    osmTags: unknownCategoryTags(category, key),
  };
}

interface GeocodeResult {
  countryCode: string;
  center: [number, number];
  boundingBox: { ne: [number, number]; sw: [number, number] };
  source: string;
  warnings: string[];
}

function validateManualBbox(bbox: { ne: [number, number]; sw: [number, number] }): void {
  const [n, e] = bbox.ne;
  const [s, w] = bbox.sw;
  if (![n, e, s, w].every(Number.isFinite)) {
    throw new Error("bounding_box coordinates must be finite numbers.");
  }
  if (n < -90 || n > 90 || s < -90 || s > 90 || e < -180 || e > 180 || w < -180 || w > 180) {
    throw new Error("bounding_box coordinates out of WGS84 bounds.");
  }
  if (n < s) {
    throw new Error("bounding_box invalid: ne latitude must be >= sw latitude.");
  }
  if (e < w) {
    throw new Error("bounding_box crosses antimeridian or has ne lng < sw lng; split into two runs.");
  }
}

export async function geocodeZone(
  zoneQuery: string,
  countryCodeHint: string | undefined,
  config: MzmEnvConfig,
  manualBbox?: { ne: [number, number]; sw: [number, number] }
): Promise<GeocodeResult> {
  const warnings: string[] = [];
  if (manualBbox) {
    validateManualBbox(manualBbox);
    const centerLat = (manualBbox.ne[0] + manualBbox.sw[0]) / 2;
    const centerLng = (manualBbox.ne[1] + manualBbox.sw[1]) / 2;
    return {
      countryCode: (countryCodeHint ?? "XX").toUpperCase(),
      center: [centerLat, centerLng],
      boundingBox: manualBbox,
      source: "manual_bounding_box",
      warnings,
    };
  }

  // Tier 1: Google Geocoding API (when key is configured)
  if (config.connectors.googlePlacesKey) {
    try {
      const url = new URL("https://maps.googleapis.com/maps/api/geocode/json");
      url.searchParams.set("address", zoneQuery);
      url.searchParams.set("key", config.connectors.googlePlacesKey);
      const res = await fetchWithTimeout(url.toString(), { timeoutMs: config.httpTimeoutMs });
      if (res.ok) {
        const data = (await res.json()) as {
          status?: string;
          results?: Array<{
            geometry?: {
              location?: { lat: number; lng: number };
              viewport?: { northeast: { lat: number; lng: number }; southwest: { lat: number; lng: number } };
            };
            address_components?: Array<{ short_name: string; types: string[] }>;
          }>;
        };
        if (data.status && data.status !== "OK") {
          warnings.push(`Google Geocoding status=${data.status}; falling back to Nominatim.`);
        }
        const first = data.results?.[0];
        const loc = first?.geometry?.location;
        const vp = first?.geometry?.viewport;
        if (loc && vp) {
          const cc =
            countryCodeHint?.toUpperCase() ??
            first.address_components?.find((c) => c.types.includes("country"))?.short_name ??
            "XX";
          return {
            countryCode: cc.toUpperCase(),
            center: [loc.lat, loc.lng],
            boundingBox: {
              ne: [vp.northeast.lat, vp.northeast.lng],
              sw: [vp.southwest.lat, vp.southwest.lng],
            },
            source: "tier1_google_geocoding_api",
            warnings,
          };
        }
      } else {
        warnings.push(`Google Geocoding HTTP ${res.status}; falling back to Nominatim.`);
      }
    } catch (err) {
      warnings.push(`Google Geocoding error (${sanitizeUrlForLog((err as Error).message)}); falling back to Nominatim.`);
    }
  }

  // Tier 3: OpenStreetMap Nominatim (no API key required)
  const nomUrl = new URL("https://nominatim.openstreetmap.org/search");
  nomUrl.searchParams.set("q", zoneQuery);
  nomUrl.searchParams.set("format", "jsonv2");
  nomUrl.searchParams.set("addressdetails", "1");
  nomUrl.searchParams.set("limit", "1");
  // `warnings` is non-empty only when Google was tried first: keep its reason in the final error.
  const fail = (what: string, nextStep: string) =>
    new Error(`${[what, ...warnings].join(" ")}\nNext step: ${nextStep}`);
  const bboxHint = "MCP clients can also pass bounding_box to skip geocoding.";

  // Only when Nominatim itself fails. If it answers that the place does not exist, that answer stands.
  const viaPhoton = async (reason: string): Promise<GeocodeResult | null> => {
    const place = await geocodeWithPhoton(zoneQuery, countryCodeHint, config);
    if (!place) return null;
    return {
      countryCode: (countryCodeHint ?? place.countryCode ?? "XX").toUpperCase(),
      center: place.center,
      boundingBox: place.boundingBox,
      source: "tier3_osm_photon",
      warnings: [...warnings, `${reason} Used Photon instead, which found '${place.name}' for '${zoneQuery}'. Check that it is the right place.`],
    };
  };

  let res: Response;
  try {
    res = await fetchWithTimeout(nomUrl.toString(), {
      timeoutMs: config.httpTimeoutMs,
      headers: { "User-Agent": config.userAgent, Accept: "application/json" },
    });
  } catch (err) {
    const place = await viaPhoton(`OpenStreetMap Nominatim did not answer: ${(err as Error).message}.`);
    if (place) return place;
    throw fail(
      `Could not look up '${zoneQuery}' in OpenStreetMap Nominatim. ${(err as Error).message}.`,
      `${connectionHint()} ${bboxHint}`
    );
  }
  if (!res.ok) {
    await res.body?.cancel().catch(() => undefined);
    const place = await viaPhoton(`OpenStreetMap Nominatim answered HTTP ${res.status}.`);
    if (place) return place;
    throw fail(
      `OpenStreetMap Nominatim (${nomUrl.host}) answered HTTP ${res.status} for '${zoneQuery}'.`,
      res.status === 429 || res.status >= 500
        ? `The public service is busy or rate-limiting: wait a minute, then retry. ${bboxHint}`
        : `Check any proxy or firewall, and MZM_USER_AGENT if you set it, then retry. ${bboxHint}`
    );
  }
  let items: Array<{
    lat: string;
    lon: string;
    boundingbox?: [string, string, string, string];
    address?: { country_code?: string };
  }>;
  try {
    items = (await res.json()) as typeof items;
  } catch {
    const place = await viaPhoton("The answer from OpenStreetMap Nominatim was not valid JSON.");
    if (place) return place;
    throw fail(
      `The answer from OpenStreetMap Nominatim (${nomUrl.host}) for '${zoneQuery}' was not valid JSON.`,
      "A proxy or network sign-in page may be intercepting requests: open the host in a browser, then retry."
    );
  }
  if (!items || items.length === 0) {
    throw fail(
      `No place found for '${zoneQuery}' in OpenStreetMap.`,
      `Check the spelling, or be more specific with city and country (e.g. "Soho, Málaga, Spain"). ${bboxHint}`
    );
  }
  const item = items[0];
  if (!item.boundingbox || item.boundingbox.length !== 4) {
    throw new Error(`Nominatim returned incomplete boundingbox for '${zoneQuery}'.`);
  }
  const south = Number(item.boundingbox[0]);
  const north = Number(item.boundingbox[1]);
  const west = Number(item.boundingbox[2]);
  const east = Number(item.boundingbox[3]);
  const lat = Number(item.lat);
  const lon = Number(item.lon);
  if (![south, north, west, east, lat, lon].every(Number.isFinite)) {
    throw new Error(`Nominatim returned non-finite coordinates for '${zoneQuery}'.`);
  }
  const cc = (countryCodeHint ?? item.address?.country_code ?? "XX").toUpperCase();
  return {
    countryCode: cc,
    center: [lat, lon],
    boundingBox: { ne: [north, east], sw: [south, west] },
    source: "tier3_osm_nominatim",
    warnings,
  };
}

export function buildGridCells(
  boundingBox: { ne: [number, number]; sw: [number, number] },
  categories: string[],
  zoneQuery: string,
  runMode: RunMode,
  maxCells: number,
  locale = "en-US"
): GridQuery[] {
  validateManualBbox(boundingBox);
  let [north, east] = boundingBox.ne;
  let [south, west] = boundingBox.sw;

  // Expand tiny bboxes symmetrically around their center
  const minSpan = 0.004;
  if (north - south < minSpan) {
    const midLat = (north + south) / 2;
    north = Math.min(90, midLat + minSpan / 2);
    south = Math.max(-90, midLat - minSpan / 2);
  }
  if (east - west < minSpan) {
    const midLng = (east + west) / 2;
    east = Math.min(180, midLng + minSpan / 2);
    west = Math.max(-180, midLng - minSpan / 2);
  }

  const latSpan = north - south;
  const lngSpan = east - west;
  const diagonalM = haversineMeters(south, west, north, east);

  let rows = 1;
  let cols = 1;
  if (runMode === "deep") {
    const desired = diagonalM > 15_000 ? 16 : diagonalM > 5_000 ? 9 : 4;
    const cap = Math.max(1, Math.min(maxCells, desired));
    if (cap >= 4) {
      const side = Math.floor(Math.sqrt(cap));
      rows = side;
      cols = side;
    } else {
      rows = 1;
      cols = cap;
    }
  }

  const cellWidthM = haversineMeters(south, west, south, east) / cols;
  const cellHeightM = haversineMeters(south, west, north, west) / rows;
  const radiusM = Math.max(350, Math.min(10_000, Math.round(Math.hypot(cellWidthM, cellHeightM) * 0.65)));

  const cells: Array<{ cellId: string; lat: number; lng: number; radiusM: number }> = [];
  let idx = 1;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const lat = south + ((r + 0.5) * latSpan) / rows;
      const lng = west + ((c + 0.5) * lngSpan) / cols;
      cells.push({
        cellId: `c${idx++}`,
        lat: Number(lat.toFixed(6)),
        lng: Number(lng.toFixed(6)),
        radiusM,
      });
    }
  }

  const gridQueries: GridQuery[] = [];
  for (const cat of categories) {
    const catHash = crypto.createHash("sha1").update(cat.toLowerCase()).digest("hex").slice(0, 4);
    const catSlug = `${normalizeKey(cat).slice(0, 12) || "cat"}_${catHash}`;
    const limitCells = runMode === "quick" ? cells.slice(0, 1) : cells;
    for (const cell of limitCells) {
      gridQueries.push({
        cell_id: `${cell.cellId}_${catSlug}`,
        category: cat,
        query: localizedQuery(cat, zoneQuery, locale),
        lat: cell.lat,
        lng: cell.lng,
        radius_m: cell.radiusM,
      });
    }
  }
  return gridQueries;
}

/** The defaults first, then the extra ones that do not search the same OpenStreetMap tags again. */
function withDeepCategories(defaults: string[], lang: string): string[] {
  const seen = new Set(defaults.map((c) => expandCategory(c).osmTags[0]));
  const extra = DEEP_CATEGORIES_BY_LANG[lang] ?? DEEP_CATEGORIES_BY_LANG.en;
  return [...defaults, ...extra.filter((c) => !seen.has(expandCategory(c).osmTags[0]))];
}

export async function planZoneGrid(
  params: {
    zone_query: string;
    niche?: string;
    categories?: string[];
    country_code?: string;
    locale?: string;
    run_mode?: RunMode;
    granularity?: "neighborhood" | "city" | "region" | "country";
    bounding_box?: { ne: [number, number]; sw: [number, number] };
    save_to_run_dir?: string;
  },
  config: MzmEnvConfig
): Promise<SearchPlan> {
  const runMode = params.run_mode ?? config.defaultMode;
  const nicheProfile = classifyNiche(params.niche);
  const geo = await geocodeZone(
    params.zone_query,
    params.country_code,
    config,
    params.bounding_box
  );
  const locale = params.locale ?? COUNTRY_TO_LOCALE[geo.countryCode] ?? "en-US";
  const lang = locale.split("-")[0].toLowerCase();
  const nicheDefaults =
    nicheProfile.niche !== null
      ? nicheProfile.localized_categories[lang] ?? nicheProfile.localized_categories.en
      : null;
  const defaults = nicheDefaults ?? DEFAULT_CATEGORIES_BY_LANG[lang] ?? DEFAULT_CATEGORIES_BY_LANG.en;
  // The extra ones follow the language of the defaults, which may fall back to English
  const defaultsLang = nicheDefaults === nicheProfile.localized_categories.en ? "en" : lang;
  const usesPaidSource = Boolean(config.connectors.googlePlacesKey || config.connectors.serpApiKey);
  const categories =
    params.categories && params.categories.length > 0
      ? params.categories
      : runMode === "deep" && !usesPaidSource
        ? withDeepCategories(defaults, defaultsLang)
        : defaults;

  const categorySynonyms: Record<string, string[]> = {};
  for (const cat of categories) {
    const expanded = expandCategory(cat).terms;
    categorySynonyms[cat] = nicheProfile.niche
      ? Array.from(new Set([...expanded, nicheProfile.niche]))
      : expanded;
  }

  const maxCells = runMode === "deep" ? config.maxGridCellsDeep : config.maxGridCellsQuick;
  const gridQueries = buildGridCells(
    geo.boundingBox,
    categories,
    params.zone_query,
    runMode,
    maxCells,
    locale
  );

  const plan: SearchPlan = {
    zone_id: slugifyZoneId(params.zone_query, geo.countryCode),
    zone_query: params.zone_query,
    country_code: geo.countryCode,
    locale,
    run_mode: runMode,
    granularity: params.granularity ?? "neighborhood",
    bounding_box: geo.boundingBox,
    center: geo.center,
    categories,
    category_synonyms: categorySynonyms,
    grid_queries: gridQueries,
    excluded_terms: ["cerrado permanentemente", "permanently closed"],
    niche: nicheProfile.niche,
    niche_type: nicheProfile.niche_type as NicheType,
    geocode_source: geo.source,
    created_at: isoNow(),
  };

  if (params.save_to_run_dir) {
    await writeJson(path.join(params.save_to_run_dir, "search_plan.json"), plan);
  }
  return plan;
}

export interface DiscoveryResult {
  source_tier: string;
  raw_count: number;
  cells_planned: number;
  cells_completed: number;
  coverage_pct: number;
  /** The source answered and has nothing. */
  empty_categories: string[];
  /** No source could be asked reliably: there may well be businesses. */
  failed_categories: string[];
  /** Listed only by the fallback search, which finds fewer. */
  fallback_categories: string[];
  warnings: string[];
  raw_file: string;
  log_file: string;
}

/** How much a listing gives you to check or contact. */
function listingDetail(row: Record<string, unknown>): number {
  const has = (key: string) => {
    const value = row[key];
    return value && (typeof value !== "object" || Object.keys(value).length > 0) ? 1 : 0;
  };
  return 2 * has("website_url") + 2 * has("phone") + has("address") + has("opening_hours");
}

/**
 * Best listings first, with one in four kept for a business without a listed website: those are
 * worth checking by hand for anyone who sells websites.
 */
function orderByDetail(rows: Record<string, unknown>[]): Record<string, unknown>[] {
  const sorted = [...rows].sort((a, b) => listingDetail(b) - listingDetail(a));
  const withSite = sorted.filter((r) => r.website_url);
  const without = sorted.filter((r) => !r.website_url);
  return sorted.map((_, i) => ((i % 4 === 3 ? without.shift() : withSite.shift()) ?? withSite.shift() ?? without.shift())!);
}

const CONTACT_FIELDS = ["phone", "website_url", "public_email", "whatsapp_url", "social_links_raw"];

function hasContact(row: Record<string, unknown>): boolean {
  return CONTACT_FIELDS.some((key) => {
    const value = row[key];
    return Boolean(value) && (typeof value !== "object" || Object.keys(value as object).length > 0);
  });
}

/**
 * Keep categories balanced and, inside each one, the listings with most to work with. Every category
 * keeps its best listing; beyond that, those with no way to contact them come last.
 */
export function roundRobinCap(rows: Record<string, unknown>[], maxResults: number): Record<string, unknown>[] {
  if (rows.length <= maxResults) return rows;
  const buckets = new Map<string, Record<string, unknown>[]>();
  for (const r of rows) {
    const key = String(r.primary_category ?? "general");
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key)!.push(r);
  }
  const lists: Record<string, unknown>[][] = [];
  const uncontactable: Record<string, unknown>[][] = [];
  for (const ordered of Array.from(buckets.values(), orderByDetail)) {
    lists.push(ordered.filter((r, i) => i === 0 || hasContact(r)));
    uncontactable.push(ordered.filter((r, i) => i > 0 && !hasContact(r)));
  }
  const ranked = [...interleave(lists), ...interleave(uncontactable)];
  const kept = ranked.slice(0, maxResults);
  // Still one in four without a listed website, even if they can only be looked up by hand
  const spare = ranked.slice(maxResults).filter((r) => !r.website_url);
  let missing = Math.floor(maxResults / 4) - kept.filter((r) => !r.website_url).length;
  for (let i = kept.length - 1; i >= buckets.size && missing > 0 && spare.length > 0; i--) {
    if (!kept[i].website_url) continue;
    kept[i] = spare.shift()!;
    missing--;
  }
  return kept;
}

/** First of each list, then the second of each, and so on. */
function interleave(lists: Record<string, unknown>[][]): Record<string, unknown>[] {
  const longest = Math.max(0, ...lists.map((l) => l.length));
  return Array.from({ length: longest }, (_, i) => lists.filter((l) => i < l.length).map((l) => l[i])).flat();
}

/**
 * Calling code and shape of a national mobile number, trunk zero included where the country
 * dials one. A country is listed only when the shape alone tells how to dial it from abroad:
 * Argentina is not, because its mobiles need a 9 that local notations write as 15 or omit.
 */
const MOBILE_NUMBERS: Record<string, { cc: string; national: RegExp; trunkZero?: boolean }> = {
  AT: { cc: "43", national: /^6\d{8,10}$/, trunkZero: true },
  AU: { cc: "61", national: /^4\d{8}$/, trunkZero: true },
  BE: { cc: "32", national: /^4\d{8}$/, trunkZero: true },
  BR: { cc: "55", national: /^[1-9]{2}9\d{8}$/, trunkZero: true },
  CA: { cc: "1", national: /^[2-9]\d{2}[2-9]\d{6}$/ },
  CH: { cc: "41", national: /^7[4-9]\d{7}$/, trunkZero: true },
  CL: { cc: "56", national: /^9\d{8}$/ },
  CO: { cc: "57", national: /^3\d{9}$/ },
  DE: { cc: "49", national: /^1[5-7]\d{8,9}$/, trunkZero: true },
  EC: { cc: "593", national: /^9\d{8}$/, trunkZero: true },
  ES: { cc: "34", national: /^[6-9]\d{8}$/ },
  FR: { cc: "33", national: /^[67]\d{8}$/, trunkZero: true },
  GB: { cc: "44", national: /^7\d{9}$/, trunkZero: true },
  IE: { cc: "353", national: /^8[3-9]\d{7}$/, trunkZero: true },
  IT: { cc: "39", national: /^3\d{8,9}$/ },
  JP: { cc: "81", national: /^[789]0\d{8}$/, trunkZero: true },
  DZ: { cc: "213", national: /^[567]\d{8}$/, trunkZero: true },
  MA: { cc: "212", national: /^[67]\d{8}$/, trunkZero: true },
  MX: { cc: "52", national: /^[2-9]\d{9}$/ },
  NL: { cc: "31", national: /^6\d{8}$/, trunkZero: true },
  PE: { cc: "51", national: /^9\d{8}$/ },
  PT: { cc: "351", national: /^9\d{8}$/ },
  US: { cc: "1", national: /^[2-9]\d{2}[2-9]\d{6}$/ },
  UY: { cc: "598", national: /^9\d{7}$/, trunkZero: true },
};

/** Digits for wa.me, which only works with a country code, or null when it cannot be told reliably. */
function whatsappDigits(raw: string, countryCode: string): string | null {
  const number = raw.split(/[;,/]/)[0].trim();
  if (!/^\+?[\d\s().-]+$/.test(number)) return null;
  const international = /^(?:\+|00)/.test(number);
  const digits = (international ? number.replace("(0)", "") : number).replace(/\D/g, "").replace(/^00/, "");
  if (international) return /^[1-9]\d{7,14}$/.test(digits) ? digits : null;

  const plan = MOBILE_NUMBERS[countryCode.toUpperCase()];
  if (!plan) return null;
  const national = plan.trunkZero ? digits.replace(/^0/, "") : digits;
  if (plan.national.test(national)) return `${plan.cc}${national}`;
  const hasCountryCode = digits.startsWith(plan.cc) && plan.national.test(digits.slice(plan.cc.length));
  return hasCountryCode ? digits : null;
}

function normalizeWhatsappTag(raw: string | undefined, countryCode: string): string | null {
  const trimmed = raw?.trim();
  if (!trimmed) return null;
  if (/^https?:\/\//i.test(trimmed)) return isWhatsappContactUrl(trimmed) ? new URL(trimmed).toString() : null;
  const digits = whatsappDigits(trimmed, countryCode);
  return digits ? `https://wa.me/${digits}` : null;
}

const SOCIAL_PLATFORM_HOSTS: Record<string, string[]> = {
  instagram: ["instagram.com"],
  facebook: ["facebook.com", "fb.com"],
  tiktok: ["tiktok.com"],
  x: ["x.com", "twitter.com"],
  linkedin: ["linkedin.com"],
  youtube: ["youtube.com", "youtu.be"],
};

function normalizeSocialTag(platform: string, raw: string | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const allowedHosts = SOCIAL_PLATFORM_HOSTS[platform] ?? [];
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
      const host = parsed.hostname.toLowerCase().replace(/^www\./, "");
      if (!allowedHosts.some((ah) => host === ah || host.endsWith(`.${ah}`))) return null;
      parsed.username = "";
      parsed.password = "";
      return parsed.toString();
    } catch {
      return null;
    }
  }
  const handle = trimmed.replace(/^@+/, "").replace(/^\/+|\/+$/g, "");
  if (!handle || handle.includes("..") || !/^[A-Za-z0-9._/-]+$/.test(handle)) return null;
  if (platform === "instagram") return `https://www.instagram.com/${handle}/`;
  if (platform === "facebook") return `https://www.facebook.com/${handle}/`;
  if (platform === "tiktok") return `https://www.tiktok.com/@${handle}`;
  if (platform === "x") return `https://x.com/${handle}`;
  if (platform === "linkedin") {
    return handle.includes("/") ? `https://www.linkedin.com/${handle}` : `https://www.linkedin.com/company/${handle}/`;
  }
  if (platform === "youtube") {
    return handle.startsWith("channel/") || handle.startsWith("c/") || handle.startsWith("user/")
      ? `https://www.youtube.com/${handle}`
      : `https://www.youtube.com/@${handle}`;
  }
  return null;
}

function extractOsmSocials(t: Record<string, string>): Record<string, string> {
  const socialRaw: Record<string, string> = {};
  const map: Array<[string, string | undefined]> = [
    ["instagram", t["contact:instagram"] ?? t.instagram],
    ["facebook", t["contact:facebook"] ?? t.facebook],
    ["tiktok", t["contact:tiktok"] ?? t.tiktok],
    ["linkedin", t["contact:linkedin"] ?? t.linkedin],
    ["youtube", t["contact:youtube"] ?? t.youtube],
    ["x", t["contact:twitter"] ?? t.twitter],
  ];
  for (const [platform, val] of map) {
    const normalized = normalizeSocialTag(platform, val);
    if (normalized) socialRaw[platform] = normalized;
  }
  return socialRaw;
}

/**
 * `disused:amenity=pub` on a place that is a restaurant today records what it used to be. It only
 * means "closed" when nothing says what the place is now.
 */
export function inferOsmBusinessStatus(tags: Record<string, string>): "OPERATIONAL" | "CLOSED_PERMANENTLY" {
  if (
    tags.disused === "yes" ||
    tags.abandoned === "yes" ||
    tags.closed === "yes" ||
    tags.shop === "vacant" ||
    (!OSM_TYPE_KEYS.some((k) => tags[k]) &&
      Object.keys(tags).some((k) => /^(?:disused|abandoned|was|demolished|removed):/.test(k)))
  ) {
    return "CLOSED_PERMANENTLY";
  }
  return "OPERATIONAL";
}

const PHONE_KEYS = [
  "phone",
  "contact:phone",
  "mobile",
  "contact:mobile",
  "phone:mobile",
  "phone_1",
  "phone_2",
  "contact:phone2",
  "contact:phone3",
];

/** The main number as listed, and those under other tags. Deduplication splits and checks them. */
function osmPhones(t: Record<string, string>): { phone: string | null; other_phones: string[] } {
  const [phone = null, ...others] = PHONE_KEYS.map((k) => t[k]).filter(Boolean);
  return { phone, other_phones: others };
}

/** Drops public places that an unmapped category matched only by name. */
function isWanted(category: string, tags: Record<string, string>): boolean {
  const key = normalizeKey(category);
  const exactType = OSM_TYPE_KEYS.some((k) => tags[k] && (tags[k] === key || tags[k] === key.replace(/s$/, "")));
  return exactType || isBusinessElement(tags);
}

function isLikelyMisTaggedOsmVenue(name: string, cat: string, tags: Record<string, string>): boolean {
  const catNorm = normalizeKey(cat);
  const nameWords = normalizeKey(name).split("_");
  return (
    (catNorm === "cafe" || catNorm === "cafeteria" || catNorm === "coffee_shop") &&
    nameWords.some((w) => w === "locutorio" || w === "locutorios") &&
    !nameWords.some((w) => /^(?:cafe|cafeteria|coffee|bar)$/.test(w)) &&
    tags.amenity === "cafe" &&
    !tags.cuisine
  );
}

function zoomForRadius(radiusM: number): string {
  if (radiusM <= 600) return "16z";
  if (radiusM <= 1500) return "15z";
  if (radiusM <= 3500) return "14z";
  if (radiusM <= 7000) return "13z";
  return "12z";
}

async function discoverViaGooglePlaces(
  plan: SearchPlan,
  config: MzmEnvConfig
): Promise<{ rows: Record<string, unknown>[]; completed: number; answered: Set<string>; warnings: string[] }> {
  const apiKey = config.connectors.googlePlacesKey!;
  const rows: Record<string, unknown>[] = [];
  const warnings: string[] = [];
  let completed = 0;
  const answered = new Set<string>();

  for (const gq of plan.grid_queries) {
    let pageToken: string | undefined;
    let pages = 0;
    let cellOk = false;
    const maxPages = plan.run_mode === "deep" ? 3 : 1;
    try {
      do {
        if (pageToken) {
          await new Promise((r) => setTimeout(r, 1500));
        }
        const body: Record<string, unknown> = {
          textQuery: gq.query,
          languageCode: plan.locale.split("-")[0],
          pageSize: 20,
          locationBias: {
            circle: {
              center: { latitude: gq.lat, longitude: gq.lng },
              radius: Math.min(50_000, gq.radius_m),
            },
          },
        };
        if (pageToken) body.pageToken = pageToken;

        const res = await fetchWithTimeout("https://places.googleapis.com/v1/places:searchText", {
          method: "POST",
          timeoutMs: config.httpTimeoutMs,
          headers: {
            "Content-Type": "application/json",
            "X-Goog-Api-Key": apiKey,
            "X-Goog-FieldMask":
              "places.id,places.displayName,places.primaryType,places.types,places.formattedAddress,places.location,places.internationalPhoneNumber,places.websiteUri,places.googleMapsUri,places.regularOpeningHours,places.priceLevel,places.rating,places.userRatingCount,places.businessStatus,nextPageToken",
          },
          body: JSON.stringify(body),
        });
        if (!res.ok) {
          warnings.push(`Places API HTTP ${res.status} on ${gq.cell_id}`);
          break;
        }
        cellOk = true;
        const data = (await res.json()) as {
          places?: Array<{
            id?: string;
            displayName?: { text?: string };
            primaryType?: string;
            types?: string[];
            formattedAddress?: string;
            location?: { latitude?: number; longitude?: number };
            internationalPhoneNumber?: string;
            websiteUri?: string;
            googleMapsUri?: string;
            regularOpeningHours?: Record<string, unknown>;
            priceLevel?: string;
            rating?: number;
            userRatingCount?: number;
            businessStatus?: string;
          }>;
          nextPageToken?: string;
        };
        for (const p of data.places ?? []) {
          rows.push({
            place_id: p.id ?? null,
            name: p.displayName?.text ?? "",
            primary_category: p.primaryType ?? gq.category,
            secondary_categories: (p.types ?? []).filter((t) => t !== p.primaryType).slice(0, 6),
            address: p.formattedAddress ?? null,
            lat: p.location?.latitude ?? null,
            lng: p.location?.longitude ?? null,
            phone: p.internationalPhoneNumber ?? null,
            website_url: p.websiteUri ?? null,
            maps_url: p.googleMapsUri ?? null,
            maps_url_is_synthetic: false,
            opening_hours: p.regularOpeningHours ?? {},
            price_level: p.priceLevel ?? null,
            rating_raw: p.rating ?? null,
            review_count_raw: p.userRatingCount ?? null,
            business_status: p.businessStatus ?? "OPERATIONAL",
            source: "tier1_google_places_api",
            cell_id: gq.cell_id,
            fetched_at: isoNow(),
          });
        }
        pageToken = data.nextPageToken;
        pages++;
      } while (pageToken && pages < maxPages);
      if (cellOk) {
        completed++;
        answered.add(gq.category);
      }
    } catch (err) {
      warnings.push(`Places error on ${gq.cell_id}: ${sanitizeUrlForLog((err as Error).message)}`);
    }
  }
  return { rows, completed, answered, warnings };
}

async function discoverViaSerpApi(
  plan: SearchPlan,
  config: MzmEnvConfig
): Promise<{ rows: Record<string, unknown>[]; completed: number; answered: Set<string>; warnings: string[] }> {
  const apiKey = config.connectors.serpApiKey!;
  const rows: Record<string, unknown>[] = [];
  const warnings: string[] = [];
  let completed = 0;
  const answered = new Set<string>();

  for (const gq of plan.grid_queries) {
    try {
      const url = new URL("https://serpapi.com/search.json");
      url.searchParams.set("engine", "google_maps");
      url.searchParams.set("q", gq.query);
      url.searchParams.set("ll", `@${gq.lat},${gq.lng},${zoomForRadius(gq.radius_m)}`);
      url.searchParams.set("hl", plan.locale.split("-")[0]);
      url.searchParams.set("api_key", apiKey);

      const res = await fetchWithTimeout(url.toString(), { timeoutMs: config.httpTimeoutMs });
      if (!res.ok) {
        warnings.push(`SerpAPI HTTP ${res.status} on ${gq.cell_id}`);
        continue;
      }
      const data = (await res.json()) as {
        local_results?: Array<{
          place_id?: string;
          title?: string;
          type?: string;
          types?: string[];
          address?: string;
          gps_coordinates?: { latitude?: number; longitude?: number };
          phone?: string;
          website?: string;
          rating?: number;
          reviews?: number;
          price?: string;
          operating_hours?: Record<string, unknown>;
        }>;
      };
      for (const p of data.local_results ?? []) {
        rows.push({
          place_id: p.place_id ?? null,
          name: p.title ?? "",
          primary_category: p.type ?? gq.category,
          secondary_categories: (p.types ?? []).filter((t) => t !== p.type).slice(0, 6),
          address: p.address ?? null,
          lat: p.gps_coordinates?.latitude ?? null,
          lng: p.gps_coordinates?.longitude ?? null,
          phone: p.phone ?? null,
          website_url: p.website ?? null,
          maps_url: p.place_id
            ? `https://www.google.com/maps/place/?q=place_id:${p.place_id}`
            : null,
          maps_url_is_synthetic: false,
          opening_hours: p.operating_hours ?? {},
          price_level: p.price ?? null,
          rating_raw: p.rating ?? null,
          review_count_raw: p.reviews ?? null,
          business_status: "OPERATIONAL",
          source: "tier2_serpapi_google_maps",
          cell_id: gq.cell_id,
          fetched_at: isoNow(),
        });
      }
      completed++;
      answered.add(gq.category);
    } catch (err) {
      warnings.push(`SerpAPI error on ${gq.cell_id}: ${sanitizeUrlForLog((err as Error).message)}`);
    }
  }
  return { rows, completed, answered, warnings };
}

const DEFAULT_OVERPASS_ENDPOINTS = [
  "https://overpass-api.de/api/interpreter",
  "https://overpass.openstreetmap.fr/api/interpreter",
  "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
  "https://overpass.kumi.systems/api/interpreter",
];

const OVERPASS_MAX_BYTES = 5 * 1024 * 1024;
const OVERPASS_ERROR_REMARK_RE = /(runtime error|timed out|timeout|memory|too busy|rate limit|error)/i;

async function getOverpassEndpoints(
  config: MzmEnvConfig,
  warnings: string[]
): Promise<string[]> {
  const override = config.overpassUrl?.trim();
  if (!override) return DEFAULT_OVERPASS_ENDPOINTS;
  try {
    const safeUrl = (await assertSafePublicUrl(override)).toString();
    return [safeUrl, ...DEFAULT_OVERPASS_ENDPOINTS.filter((u) => u !== safeUrl)];
  } catch (err) {
    warnings.push(
      `Ignored unsafe/invalid MZM_OVERPASS_URL (${sanitizeUrlForLog((err as Error).message)}); using default public mirrors.`
    );
    return DEFAULT_OVERPASS_ENDPOINTS;
  }
}

async function discoverViaOverpass(
  plan: SearchPlan,
  config: MzmEnvConfig,
  maxResults: number,
  categories = plan.categories,
  isRetry = false
): Promise<{
  rows: Record<string, unknown>[];
  completed: number;
  failedCats: string[];
  emptyCats: string[];
  warnings: string[];
  usedEndpoint: string | null;
}> {
  const { ne, sw } = plan.bounding_box;
  const bbox = `${sw[0]},${sw[1]},${ne[0]},${ne[1]}`;
  const warnings: string[] = [];
  const rows: Record<string, unknown>[] = [];
  const failedCats: string[] = [];
  const emptyCats: string[] = [];
  let completed = 0;
  let preferredEndpoint: string | null = null;
  const endpoints = await getOverpassEndpoints(config, warnings);

  for (const cat of categories) {
    // Nobody answers so far: ask one server per category, not all. Every category still gets its chance.
    const oneServer = completed === 0 && failedCats.length >= 2;
    const { osmTags } = expandCategory(cat);
    const clauses = osmTags
      .map((tag) => `node${tag}(${bbox});way${tag}(${bbox});relation${tag}(${bbox});`)
      .join("\n  ");
    const limit = Math.min(500, Math.max(200, maxResults));
    const overpassQuery = `[out:json][timeout:15];(\n  ${clauses}\n);out center tags ${limit};`;

    const ordered: string[] = preferredEndpoint
      ? [preferredEndpoint, ...endpoints.filter((e: string) => e !== preferredEndpoint)]
      : oneServer
        ? [endpoints[failedCats.length % endpoints.length]]
        : endpoints;

    let catSucceeded = false;
    for (const endpoint of ordered) {
      const hostLabel = safeHost(endpoint);
      const isPreferred = endpoint === preferredEndpoint;
      const attemptTimeout = isPreferred || (isRetry && !oneServer)
        ? Math.max(config.httpTimeoutMs, 20_000)
        : 7_500;
      try {
        const res = await fetchWithTimeout(endpoint, {
          method: "POST",
          redirect: "manual",
          timeoutMs: attemptTimeout,
          headers: {
            "Content-Type": "application/x-www-form-urlencoded",
            Accept: "application/json",
            "User-Agent": config.userAgent,
          },
          body: `data=${encodeURIComponent(overpassQuery)}`,
        });
        if (!res.ok) {
          await res.body?.cancel().catch(() => undefined);
          warnings.push(`Overpass (${hostLabel}) HTTP ${res.status} for '${cat}'`);
          continue;
        }
        const rawText = await readBodyWithLimit(res, OVERPASS_MAX_BYTES);
        const data = JSON.parse(rawText) as {
          remark?: string;
          elements?: Array<{
            type: string;
            id: number;
            lat?: number;
            lon?: number;
            center?: { lat: number; lon: number };
            tags?: Record<string, string>;
          }>;
        };
        if (data.remark && OVERPASS_ERROR_REMARK_RE.test(data.remark)) {
          const cleanRemark = data.remark.replace(/[\r\n]+/g, " ").slice(0, 140);
          warnings.push(`Overpass (${hostLabel}) error remark for '${cat}': ${cleanRemark}`);
          continue;
        }
        preferredEndpoint = endpoint;
        catSucceeded = true;
        let addedForCat = 0;
        for (const el of data.elements ?? []) {
          const t = el.tags ?? {};
          const name = t.name?.trim();
          if (!name || !isWanted(cat, t)) continue;
          if (isLikelyMisTaggedOsmVenue(name, cat, t)) {
            warnings.push(`Skipped likely mis-tagged OSM venue '${name}' for category '${cat}'.`);
            continue;
          }
          const at = (part: string) => t[`addr:${part}`] ?? t[`contact:${part}`];
          const street = [at("street") ?? at("place"), at("housenumber")].filter(Boolean).join(" ");
          const addr = [street, at("postcode"), at("city")].filter(Boolean).join(", ");
          const socialRaw = extractOsmSocials(t);
          const lat = el.lat ?? el.center?.lat ?? null;
          const lng = el.lon ?? el.center?.lon ?? null;
          rows.push({
            place_id: null,
            name,
            primary_category: cat,
            secondary_categories: [t.amenity, t.shop, t.healthcare, t.office, t.tourism].filter(Boolean),
            address: addr || null,
            lat,
            lng,
            ...osmPhones(t),
            public_email: t.email ?? t["contact:email"] ?? null,
            website_url: t.website ?? t["contact:website"] ?? t.url ?? t["contact:url"] ?? null,
            whatsapp_url: normalizeWhatsappTag(t["contact:whatsapp"] ?? t.whatsapp, plan.country_code),
            social_links_raw: socialRaw,
            opening_hours: t.opening_hours ? { raw: t.opening_hours } : {},
            maps_url:
              lat !== null && lng !== null
                ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${name} ${lat},${lng}`)}`
                : null,
            maps_url_is_synthetic: true,
            business_status: inferOsmBusinessStatus(t),
            source: "tier3_osm_overpass_public",
            cell_id: `osm_${normalizeKey(cat)}`,
            fetched_at: isoNow(),
          });
          addedForCat++;
        }
        if (addedForCat === 0) emptyCats.push(cat);
        completed++;
        break;
      } catch (err) {
        warnings.push(
          `Overpass (${hostLabel}) error for '${cat}': ${sanitizeUrlForLog((err as Error).message)}`
        );
      }
    }
    if (!catSucceeded) {
      failedCats.push(cat);
      warnings.push(oneServer ? `Overpass did not answer for '${cat}'.` : `All Overpass mirrors failed for '${cat}'.`);
    }
  }
  return { rows, completed, failedCats, emptyCats, warnings, usedEndpoint: preferredEndpoint };
}

/** How long to wait before asking Overpass again. Tests set it to zero. */
export const overpassRetry = { delayMs: 10_000 };

/** "dentist" for clínica dental: Nominatim knows the usual types by their English name. */
function nominatimPhrase(category: string): string | undefined {
  const tag = /^\["(?:amenity|shop|tourism)"="([a-z_]+)"\]$/.exec(expandCategory(category).osmTags[0] ?? "");
  return tag?.[1].replace(/_/g, " ");
}

async function discoverViaNominatimPoi(
  plan: SearchPlan,
  categories: string[],
  config: MzmEnvConfig,
  maxResults: number
): Promise<{
  rows: Record<string, unknown>[];
  foundCats: string[];
  warnings: string[];
}> {
  const { ne, sw } = plan.bounding_box;
  // Nominatim viewbox order: left,top,right,bottom (west,north,east,south)
  const viewbox = `${sw[1]},${ne[0]},${ne[1]},${sw[0]}`;
  const warnings: string[] = [];
  const rows: Record<string, unknown>[] = [];
  const foundCats: string[] = [];

  // The plain English name of the tag finds places by type; the words as typed are the second try
  const searches = categories.flatMap((cat) =>
    Array.from(new Set([nominatimPhrase(cat), cat].filter(Boolean) as string[]), (phrase) => ({ cat, phrase }))
  );
  let asked = 0;
  for (const { cat, phrase } of searches) {
    if (foundCats.includes(cat)) continue;
    // Respect Nominatim 1 req/sec public usage policy
    if (asked++ > 0) await new Promise((r) => setTimeout(r, 1050));
    try {
      const url = new URL("https://nominatim.openstreetmap.org/search");
      url.searchParams.set("q", phrase);
      url.searchParams.set("format", "jsonv2");
      url.searchParams.set("extratags", "1");
      url.searchParams.set("addressdetails", "1");
      url.searchParams.set("bounded", "1");
      url.searchParams.set("viewbox", viewbox);
      url.searchParams.set(
        "limit",
        String(Math.min(50, Math.max(10, Math.ceil(maxResults / Math.max(1, plan.categories.length)))))
      );
      const res = await fetchWithTimeout(url.toString(), {
        redirect: "manual",
        timeoutMs: config.httpTimeoutMs,
        headers: { "User-Agent": config.userAgent, Accept: "application/json" },
      });
      if (!res.ok) {
        await res.body?.cancel().catch(() => undefined);
        warnings.push(`Nominatim POI HTTP ${res.status} for '${cat}'`);
        continue;
      }
      const rawText = await readBodyWithLimit(res, OVERPASS_MAX_BYTES);
      const items = JSON.parse(rawText) as Array<{
        name?: string;
        display_name?: string;
        category?: string;
        type?: string;
        lat?: string;
        lon?: string;
        extratags?: Record<string, string>;
        address?: Record<string, string>;
      }>;
      let addedForCat = 0;
      for (const el of items) {
        const name = el.name?.trim();
        if (!name) continue;
        const t = el.extratags ?? {};
        // Nominatim reports the main tag as category/type, not among the extra tags
        const mainTag = el.category && el.type ? { [el.category]: el.type } : {};
        // A free-text search also returns streets and squares that contain the word
        if (el.category && !isBusinessElement({ ...t, ...mainTag })) continue;
        if (isLikelyMisTaggedOsmVenue(name, cat, { ...t, ...mainTag })) {
          warnings.push(`Skipped likely mis-tagged OSM venue '${name}' for category '${cat}'.`);
          continue;
        }
        const a = el.address ?? {};
        const street = [a.road, a.house_number].filter(Boolean).join(" ");
        const addr = [street, a.postcode, a.city ?? a.town ?? a.village].filter(Boolean).join(", ");
        const socialRaw = extractOsmSocials(t);
        const lat = el.lat !== undefined ? Number(el.lat) : null;
        const lng = el.lon !== undefined ? Number(el.lon) : null;
        rows.push({
          place_id: null,
          name,
          primary_category: cat,
          secondary_categories: el.type ? [el.type] : [],
          address: addr || null,
          lat: lat !== null && Number.isFinite(lat) ? lat : null,
          lng: lng !== null && Number.isFinite(lng) ? lng : null,
          ...osmPhones(t),
          public_email: t.email ?? t["contact:email"] ?? null,
          website_url: t.website ?? t["contact:website"] ?? t.url ?? t["contact:url"] ?? null,
          whatsapp_url: normalizeWhatsappTag(t["contact:whatsapp"] ?? t.whatsapp, plan.country_code),
          social_links_raw: socialRaw,
          opening_hours: t.opening_hours ? { raw: t.opening_hours } : {},
          maps_url:
            lat !== null && lng !== null && Number.isFinite(lat) && Number.isFinite(lng)
              ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${name} ${lat},${lng}`)}`
              : null,
          maps_url_is_synthetic: true,
          business_status: inferOsmBusinessStatus({ ...t, ...mainTag }),
          source: "tier3_osm_nominatim_poi",
          cell_id: `nom_${normalizeKey(cat)}`,
          fetched_at: isoNow(),
        });
        addedForCat++;
      }
      if (addedForCat > 0) foundCats.push(cat);
    } catch (err) {
      warnings.push(`Nominatim POI error for '${cat}': ${sanitizeUrlForLog((err as Error).message)}`);
    }
  }
  return { rows, foundCats, warnings };
}

export async function discoverBusinesses(
  plan: SearchPlan,
  runDir: string,
  config: MzmEnvConfig,
  maxResults = 150
): Promise<DiscoveryResult> {
  const rawFile = path.join(runDir, "raw_places.jsonl");
  const logFile = path.join(runDir, "extraction_log.json");

  let tier = "tier3_osm_overpass_public";
  let result: { rows: Record<string, unknown>[]; completed: number; answered?: Set<string>; warnings: string[] } = {
    rows: [],
    completed: 0,
    warnings: [],
  };
  let emptyCategories: string[] = [];
  let failedCategories: string[] = [];
  let fallbackCategories: string[] = [];
  let planned = plan.grid_queries.length;
  const allWarnings: string[] = [];

  if (config.connectors.googlePlacesKey) {
    tier = "tier1_google_places_api";
    result = await discoverViaGooglePlaces(plan, config);
    allWarnings.push(...result.warnings);
  }
  if (result.completed === 0 && config.connectors.serpApiKey) {
    if (tier !== "tier3_osm_overpass_public") {
      allWarnings.push(`Fallback from ${tier} to tier2_serpapi_google_maps after 0 completed cells.`);
    }
    tier = "tier2_serpapi_google_maps";
    result = await discoverViaSerpApi(plan, config);
    allWarnings.push(...result.warnings);
  }
  if (result.completed > 0) {
    failedCategories = plan.categories.filter((c) => !result.answered!.has(c));
  } else {
    if (tier !== "tier3_osm_overpass_public") {
      allWarnings.push(`Fallback from ${tier} to tier3_osm_overpass_public after 0 completed cells.`);
    }
    tier = "tier3_osm_overpass_public";
    planned = plan.categories.length;
    const ov = await discoverViaOverpass(plan, config, maxResults);
    allWarnings.push(...ov.warnings);
    // Busy public servers often recover in seconds. With no answer of any kind, there is no point.
    if (ov.failedCats.length > 0 && (ov.completed > 0 || ov.warnings.some((w) => /\bHTTP \d{3}\b|error remark|did not answer|ECONNRESET/.test(w)))) {
      await new Promise((r) => setTimeout(r, overpassRetry.delayMs));
      // The first two asked every server already; the others may have had only one try
      const order = [...ov.failedCats.slice(2), ...ov.failedCats.slice(0, 2)];
      const again = await discoverViaOverpass(plan, config, maxResults, order, true);
      allWarnings.push(...again.warnings);
      ov.rows.push(...again.rows);
      ov.completed += again.completed;
      ov.emptyCats.push(...again.emptyCats);
      ov.failedCats = plan.categories.filter((c) => again.failedCats.includes(c));
    }
    result = { rows: ov.rows, completed: ov.completed, warnings: ov.warnings };
    emptyCategories = [...ov.emptyCats];

    // Last resort: a bounded Nominatim search, which finds some businesses but never proves there are none
    if (ov.failedCats.length > 0) {
      const nom = await discoverViaNominatimPoi(plan, ov.failedCats, config, maxResults);
      allWarnings.push(...nom.warnings);
      result.rows.push(...nom.rows);
      result.completed += nom.foundCats.length;
      fallbackCategories = nom.foundCats;
      failedCategories = ov.failedCats.filter((c) => !nom.foundCats.includes(c));
      if (fallbackCategories.length > 0) {
        allWarnings.push(
          `Overpass did not answer for ${fallbackCategories.join(", ")}: these come from the tier3_osm_nominatim_poi fallback, which lists fewer businesses. Run again later for the full list.`
        );
      }
      if (failedCategories.length > 0) {
        allWarnings.push(
          `Could not check ${failedCategories.join(", ")}: the map servers did not answer. This does not mean there are none. Run again later.`
        );
      }
      if (ov.completed === 0 && nom.foundCats.length > 0) {
        tier = "tier3_osm_nominatim_poi";
      }
    }
  }

  // One place can match two categories: list it once, so that it does not use up two results
  const seen = new Set<string>();
  const uniqueRows = result.rows.filter((r) => {
    if (r.lat == null || r.lng == null) return true;
    const key = JSON.stringify([r.place_id, r.name, r.lat, r.lng, r.phone]);
    return !seen.has(key) && seen.add(key);
  });
  const trimmedRows = roundRobinCap(uniqueRows, maxResults);
  await writeJsonl(rawFile, trimmedRows);

  const coveragePct = planned > 0 ? Number(((result.completed / planned) * 100).toFixed(1)) : 0;
  await writeJson(logFile, {
    zone_id: plan.zone_id,
    source_tier: tier,
    run_mode: plan.run_mode,
    cells_planned: planned,
    cells_completed: result.completed,
    coverage_pct: coveragePct,
    empty_categories: emptyCategories,
    failed_categories: failedCategories,
    fallback_categories: fallbackCategories,
    raw_count: trimmedRows.length,
    warnings: allWarnings,
    captured_at: isoNow(),
  });

  // No source answered. An empty report would read as "no businesses here", which is not what happened.
  if (planned > 0 && result.completed === 0) {
    const failures = new Set(
      allWarnings
        .filter((w) => /Could not reach|\bHTTP \d{3}\b| error/.test(w))
        .map((w) => w.replace(/^.*(?=Could not reach )/, "").replace(/ (?:for '.*?'|on \S+?)(?=:|$)/, ""))
    );
    throw new Error(
      `No discovery source answered for '${plan.zone_query}'. ${[...failures].slice(0, 8).join("; ")}. ` +
        `Details: ${logFile}\n` +
        `Next step: ${connectionHint()} If only Overpass is blocked or busy, set MZM_OVERPASS_URL to another public HTTPS Overpass endpoint. ` +
        "MCP clients can also add records with mzm_ingest_raw_places."
    );
  }

  return {
    source_tier: tier,
    raw_count: trimmedRows.length,
    cells_planned: planned,
    cells_completed: result.completed,
    coverage_pct: coveragePct,
    empty_categories: emptyCategories,
    failed_categories: failedCategories,
    fallback_categories: fallbackCategories,
    warnings: allWarnings,
    raw_file: rawFile,
    log_file: logFile,
  };
}
