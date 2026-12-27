import type { CheerioAPI } from "cheerio";

/** schema.org LocalBusiness and its subtypes, lower case. */
const LOCAL_BUSINESS_TYPES = new Set(
  `localbusiness animalshelter archiveorganization automotivebusiness autobodyshop autodealer autopartsstore
  autorental autorepair autowash gasstation motorcycledealer motorcyclerepair childcare dentist
  drycleaningorlaundry emergencyservice firestation hospital policestation employmentagency
  entertainmentbusiness adultentertainment amusementpark artgallery casino comedyclub movietheater nightclub
  financialservice accountingservice automatedteller bankorcreditunion insuranceagency foodestablishment bakery
  barorpub brewery cafeorcoffeeshop distillery fastfoodrestaurant icecreamshop restaurant winery
  governmentoffice postoffice healthandbeautybusiness beautysalon dayspa hairsalon healthclub nailsalon
  tattooparlor homeandconstructionbusiness electrician generalcontractor hvacbusiness housepainter locksmith
  movingcompany plumber roofingcontractor internetcafe legalservice attorney notary library lodgingbusiness
  bedandbreakfast campground hostel hotel motel resort skiresort vacationrental medicalbusiness medicalclinic
  covidtestingfacility communityhealth dermatology dietnutrition emergency geriatric gynecologic midwifery nursing
  obstetric oncologic optician optometric otolaryngologic pediatric pharmacy physician physiotherapy
  plasticsurgery podiatric primarycare psychiatric publichealth veterinarycare professionalservice radiostation
  realestateagent recyclingcenter selfstorage shoppingcenter sportsactivitylocation bowlingalley exercisegym
  golfcourse publicswimmingpool sportsclub stadiumorarena tenniscomplex store bikestore bookstore clothingstore
  computerstore conveniencestore departmentstore electronicsstore florist furniturestore gardenstore grocerystore
  hardwarestore hobbyshop homegoodsstore jewelrystore liquorstore mensclothingstore mobilephonestore
  movierentalstore musicstore officeequipmentstore outletstore pawnshop petstore shoestore sportinggoodsstore
  tireshop toystore wholesalestore televisionstation touristinformationcenter travelagency`.split(/\s+/)
);

function isLocalType(type: unknown): boolean {
  if (typeof type !== "string") return false;
  return LOCAL_BUSINESS_TYPES.has(type.trim().toLowerCase().replace(/^(?:https?:\/\/schema\.org\/|schema:)/, ""));
}

/** Follows only links that describe the page's own subject, never e.g. a reviewed or nearby business. */
function describesLocalBusiness(node: unknown, depth = 0): boolean {
  if (depth > 6 || node === null || typeof node !== "object") return false;
  if (Array.isArray(node)) return node.some((n) => describesLocalBusiness(n, depth + 1));
  const item = node as Record<string, unknown>;
  const types = Array.isArray(item["@type"]) ? item["@type"] : [item["@type"]];
  if (types.some(isLocalType)) return true;
  return ["@graph", "mainEntity", "about", "publisher"].some((key) => describesLocalBusiness(item[key], depth + 1));
}

/** Real pages often ship JSON-LD with trailing commas or raw line breaks: read the declared types directly. */
function declaredTypes(source: string): string[] {
  return [...source.matchAll(/"@type"\s*:\s*(?:"([^"]{0,200})"|\[([^\][]{0,1000})\])/g)].flatMap((m) =>
    m[1] !== undefined ? [m[1]] : m[2].split(",").map((t) => t.replace(/["\s]/g, ""))
  );
}

export function hasLocalBusinessSchema($: CheerioAPI): boolean {
  return $('script[type="application/ld+json" i]')
    .toArray()
    .some((el) => {
      const source = $(el).text();
      try {
        return describesLocalBusiness(JSON.parse(source));
      } catch {
        return declaredTypes(source).some(isLocalType);
      }
    });
}
