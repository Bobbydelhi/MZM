import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { classifyNiche, detectReportLanguage } from "../src/niche.js";

describe("niche classification", () => {
  const techNiches: Array<[string, string]> = [
    ["web design", "lead_web_conversion"],
    ["diseño web", "lead_web_conversion"],
    ["mobile app design", "lead_web_conversion"],
    ["websites", "lead_web_conversion"],
    ["Shopify stores", "lead_web_conversion"],
    ["chatbots", "ai_whatsapp_automation"],
    ["AI agents", "ai_whatsapp_automation"],
    ["automatizaciones", "ai_whatsapp_automation"],
    ["automatización con n8n", "ai_whatsapp_automation"],
  ];
  for (const [niche, topService] of techNiches) {
    it(`"${niche}" is tech and leads with ${topService}`, () => {
      const profile = classifyNiche(niche);
      assert.equal(profile.niche_type, "tech");
      assert.equal(profile.preferred_service_ids[0], topService);
    });
  }

  const nonTechNiches: Array<[string, string]> = [
    ["tarjetas NFC para reseñas", "reputation_reviews"],
    ["fotografía gastronómica", "social_content"],
    ["interior design", "social_content"],
    ["branding", "social_content"],
    ["SEO local", "gbp_local_seo"],
    ["business consulting", "reputation_reviews"],
    ["consultoría", "reputation_reviews"],
  ];
  for (const [niche, topService] of nonTechNiches) {
    it(`"${niche}" is non-tech and leads with ${topService}`, () => {
      const profile = classifyNiche(niche);
      assert.equal(profile.niche_type, "non_tech");
      assert.equal(profile.preferred_service_ids[0], topService);
    });
  }

  it("recognises consulting in both languages and plural forms", () => {
    for (const niche of ["consulting", "consultancy", "consultoría", "auditorías", "operational audits"]) {
      assert.equal(classifyNiche(niche).is_consulting_or_ops, true, niche);
    }
  });

  it("does not match keywords inside longer words", () => {
    const profile = classifyNiche("botany workshops");
    assert.equal(profile.is_automation_or_ai, false);
    assert.equal(profile.niche_type, "non_tech");
  });

  it("treats blank niches as general without claiming an offer", () => {
    for (const niche of [undefined, null, "", "   "]) {
      const profile = classifyNiche(niche);
      assert.equal(profile.niche, null);
      assert.equal(profile.niche_type, "general");
      assert.deepEqual(profile.preferred_service_ids, []);
    }
  });
});

describe("report language detection", () => {
  const spanish = [
    "diseño web",
    "diseno web",
    "páginas web",
    "posicionamiento web",
    "mantenimiento de piscinas",
    "cámaras de seguridad",
    "reformas de cocinas",
    "AUTOMATIZACIÓN",
    "¿clientes?",
  ];
  for (const niche of spanish) {
    it(`detects Spanish in "${niche}"`, () => assert.equal(detectReportLanguage(niche), "es"));
  }

  const english = ["web design", "photo sessions", "security cameras", "pool maintenance", "media training", "Madrid", "  "];
  for (const niche of english) {
    it(`keeps English for "${niche}"`, () => assert.equal(detectReportLanguage(niche), "en"));
  }

  it("lets an explicit language win over the text", () => {
    assert.equal(detectReportLanguage("diseño web", "en"), "en");
    assert.equal(detectReportLanguage("web design", "es"), "es");
  });
});
