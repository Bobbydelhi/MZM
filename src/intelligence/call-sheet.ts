import type { NicheProfile } from "../niche.js";
import type { AuditRecord, BusinessBase, CallSheet, OpportunityRecord, ReportLanguage, ServiceId } from "../types.js";
import { missingContactPhrase, type MissingBasis } from "./pitch-basis.js";
import type { WebsiteAbsence } from "./website-absence.js";

const TOPIC: Record<ReportLanguage, Record<ServiceId, string>> = {
  en: {
    gbp_local_seo: "the Google profile",
    lead_web_conversion: "the website",
    reputation_reviews: "customer reviews",
    paid_ads: "advertising",
    social_content: "social media",
    ai_whatsapp_automation: "bookings and enquiries",
  },
  es: {
    gbp_local_seo: "el perfil de Google",
    lead_web_conversion: "la web",
    reputation_reviews: "las reseñas",
    paid_ads: "la publicidad",
    social_content: "las redes sociales",
    ai_whatsapp_automation: "las reservas y consultas",
  },
};

const QUESTIONS: Record<ReportLanguage, Record<ServiceId, string[]>> = {
  en: {
    gbp_local_seo: [
      "Do people tell you they found you on Google Maps?",
      "Who keeps the hours and photos up to date?",
      "Which service would you most like to be found for?",
    ],
    lead_web_conversion: [
      "How do new customers usually find you?",
      "What happens when someone wants to book or ask something while you are closed?",
      "If the website brought you one more customer a week, what would that be worth?",
    ],
    reputation_reviews: [
      "How do you ask a happy customer for a review today?",
      "Who replies to the reviews?",
      "Do new customers mention them?",
    ],
    paid_ads: [
      "Have you tried ads before? How did it go?",
      "What is a new customer worth to you?",
      "Could you serve more customers next month?",
    ],
    social_content: [
      "Do customers come to you from social media?",
      "Who posts now, and how long does it take?",
      "What would you like people to see before they visit?",
    ],
    ai_whatsapp_automation: [
      "Who answers messages while you are with a customer?",
      "How many calls or messages do you think go unanswered in a week?",
      "What do you do when someone asks for a price and does not come back?",
    ],
  },
  es: {
    gbp_local_seo: [
      "¿La gente os dice que os encontró en Google Maps?",
      "¿Quién actualiza el horario y las fotos?",
      "¿Por qué servicio os gustaría que os encontraran?",
    ],
    lead_web_conversion: [
      "¿Cómo os encuentran los clientes nuevos?",
      "¿Qué pasa si alguien quiere reservar o preguntar cuando estáis cerrados?",
      "Si la web os trajera un cliente más a la semana, ¿cuánto valdría para vosotros?",
    ],
    reputation_reviews: [
      "¿Cómo le pedís hoy una reseña a un cliente contento?",
      "¿Quién responde a las reseñas?",
      "¿Los clientes nuevos las mencionan?",
    ],
    paid_ads: [
      "¿Habéis probado antes con anuncios? ¿Qué tal fue?",
      "¿Cuánto vale para vosotros un cliente nuevo?",
      "¿Podríais atender a más clientes el mes que viene?",
    ],
    social_content: [
      "¿Os llegan clientes desde las redes?",
      "¿Quién publica ahora y cuánto tiempo le lleva?",
      "¿Qué os gustaría que viera la gente antes de venir?",
    ],
    ai_whatsapp_automation: [
      "¿Quién contesta los mensajes mientras atendéis a un cliente?",
      "¿Cuántas llamadas o mensajes diríais que se quedan sin contestar a la semana?",
      "¿Qué hacéis cuando alguien pide precio y no vuelve?",
    ],
  },
};

export interface CallSheetInput {
  record: Pick<OpportunityRecord, "name" | "primary_service_id" | "primary_service_name">;
  biz: BusinessBase;
  web: AuditRecord | undefined;
  /** Rating and count read on Google; null when Google was not read. */
  googleRating: { rating: number; reviews: number } | null;
  basis: MissingBasis | null;
  absence: WebsiteAbsence | null;
  niche: NicheProfile;
  lang: ReportLanguage;
}

/** One thing the audit saw, as you would say it to the owner. Null when nothing was observed. */
function spokenFinding(input: CallSheetInput): string | null {
  const { record, biz, web, googleRating, basis, absence, lang } = input;
  const es = lang === "es";
  if (basis !== null) return null;
  const s = web?.signals ?? {};
  switch (record.primary_service_id) {
    case "lead_web_conversion": {
      if (absence === "social_page") {
        return es
          ? "la web que indicáis lleva a una red social o página de enlaces, no a un sitio propio"
          : "the website you list opens a social or link page, not a site of your own";
      }
      if (absence !== null || web?.status !== "ok") return null;
      if (s.mobile_viewport_ok === false) {
        return es ? "vuestra web no está adaptada al móvil" : "your website is not set up for phones";
      }
      return missingContactPhrase(biz, web, lang);
    }
    case "ai_whatsapp_automation":
      return missingContactPhrase(biz, web, lang);
    case "reputation_reviews": {
      if (!googleRating) return null;
      const { rating, reviews } = googleRating;
      return es
        ? `tenéis ${reviews} reseñas en Google, con una media de ${rating.toFixed(1).replace(".", ",")}`
        : `you have ${reviews} Google reviews, with an average of ${rating.toFixed(1)}`;
    }
    default:
      return null;
  }
}

function firstChannel(biz: BusinessBase, web: AuditRecord | undefined, es: boolean): CallSheet["first_contact"] {
  const s = web?.signals ?? {};
  if (biz.phone_e164) return { channel: "phone", note: es ? "Llama." : "Call." };
  if (s.has_tel_link === true) {
    return { channel: "phone", note: es ? "Llama: el teléfono está en su web." : "Call: the number is on its website." };
  }
  if (biz.address) {
    return { channel: "visit", note: es ? `Sin teléfono en los datos. Visita: ${biz.address}.` : `No phone in the data. Visit: ${biz.address}.` };
  }
  if (biz.public_email || s.public_email_detected) {
    return { channel: "email", note: es ? "Solo hay correo. Revisa antes las normas." : "Email only. Check the rules first." };
  }
  return { channel: "find", note: es ? "Busca primero un teléfono o una dirección." : "Look for a phone number or an address first." };
}

/** What to say, ask and avoid with one business. It states only what the audit observed. */
export function buildCallSheet(input: CallSheetInput): CallSheet | null {
  const { record, biz, web, basis, niche, lang } = input;
  const service = record.primary_service_id;
  if (!service) return null;
  const es = lang === "es";
  const topic = TOPIC[lang][service];
  const offer = niche.niche ?? topic;
  const finding = spokenFinding(input);

  const intro = es
    ? `Hola, soy (tu nombre). Ayudo a negocios de la zona con ${offer}.`
    : `Hi, I'm (your name). I help local businesses with ${offer}.`;
  const avoid = [
    es
      ? "No digas que pierden clientes o dinero: MZM no lo ha medido."
      : "Do not say they are losing customers or money: MZM did not measure it.",
    es
      ? "No prometas resultados, puestos en Google ni plazos que no puedas cumplir."
      : "Do not promise results, a Google position or a deadline you cannot keep.",
  ];
  if (!finding) {
    avoid.unshift(
      es
        ? "No digas que tienen un problema: aún no hay ninguno confirmado."
        : "Do not say they have a problem: none is confirmed yet."
    );
  }

  return {
    goal: es
      ? "Consigue una reunión de 15 minutos o permiso para enviar un ejemplo. No intentes cerrar la venta en esta llamada."
      : "Get a 15-minute meeting or permission to send an example. Do not try to close the sale on this call.",
    first_contact: firstChannel(biz, web, es),
    check_before: finding
      ? es
        ? `Comprueba que sigue siendo cierto: «${finding}».`
        : `Check that this is still true: "${finding}".`
      : es
        ? `Mira ${topic} antes de llamar y busca algo concreto que mejorar.`
        : `Look at ${topic} before you call and find one specific thing to improve.`,
    gatekeeper: es
      ? `Hola, soy (tu nombre). ¿Quién lleva ${topic} en ${record.name}? ¿A qué hora puedo encontrarle?`
      : `Hi, I'm (your name). Who looks after ${topic} at ${record.name}? When is a good time to reach them?`,
    opener: finding
      ? es
        ? `${intro} He mirado ${record.name} y he visto que ${finding}. ¿Tienes un minuto?`
        : `${intro} I looked at ${record.name} and noticed that ${finding}. Do you have a minute?`
      : es
        ? `${intro} ¿Puedo hacerte una pregunta rápida sobre ${topic}?`
        : `${intro} Can I ask you one quick question about ${topic}?`,
    questions: QUESTIONS[lang][service],
    sell_yourself: es
      ? "Cuenta un resultado real: «Con (cliente) conseguimos (resultado) en (tiempo)». Si aún no tienes clientes, dilo y ofrece un ejemplo gratis. No te lo inventes."
      : 'Give one real result: "For (client) we got (result) in (time)." If you have no clients yet, say so and offer a free example. Never make one up.',
    ask: es
      ? `¿Te preparo un ejemplo corto para ${record.name} y lo vemos el (día) en 15 minutos?`
      : `Can I make a short example for ${record.name} and show you on (day)? It takes 15 minutes.`,
    objections: es
      ? [
          { they_say: "Es caro.", you_say: "Lo entiendo. ¿Comparado con qué? Podemos empezar por una parte pequeña y decides cuando la veas." },
          { they_say: "Ya tenemos a alguien.", you_say: `Perfecto, no te pido que cambies. ¿También se ocupa de ${topic}? Si estáis contentos, no te molesto más.` },
          { they_say: "Mándame un correo.", you_say: "Claro. Para que te sirva, ¿qué te interesa más: un ejemplo o el precio? ¿Te llamo el (día) para ver qué te parece?" },
          { they_say: "No tengo tiempo.", you_say: "Por eso el trabajo lo haría yo. De ti necesito 15 minutos. ¿Mejor el (día) o el (día)?" },
        ]
      : [
          { they_say: "It's too expensive.", you_say: "I understand. Compared with what? We can start with one small part, and you decide once you see it." },
          { they_say: "We already have someone.", you_say: `Good, I'm not asking you to change. Do they also look after ${topic}? If you are happy with it, I'll leave you to it.` },
          { they_say: "Send me an email.", you_say: "Sure. To make it useful, what matters more to you: an example or the price? Can I call you on (day) to hear what you think?" },
          { they_say: "I don't have time.", you_say: "That is why I would do the work. I need 15 minutes from you. Is (day) or (day) better?" },
        ],
    email: {
      subject: es ? `${record.name}: una idea para ${topic}` : `${record.name}: an idea for ${topic}`,
      body: es
        ? `Hola:\n\nSoy (tu nombre) y ayudo a negocios de la zona con ${offer}. ${finding ? `He mirado ${record.name} y he visto que ${finding}.` : `Me gustaría hacerte una pregunta sobre ${topic}.`}\n\n¿Te preparo un ejemplo corto y lo vemos en 15 minutos? No te compromete a nada.\n\n(Tu nombre, empresa y teléfono)\n\nSi prefieres que no te escriba, responde «no» y no volveré a hacerlo.`
        : `Hello,\n\nI'm (your name) and I help local businesses with ${offer}. ${finding ? `I looked at ${record.name} and noticed that ${finding}.` : `I would like to ask you a question about ${topic}.`}\n\nCan I make a short example and show you in 15 minutes? There is no obligation.\n\n(Your name, company and phone)\n\nIf you would rather not hear from me, reply "no" and I will not write again.`,
      before_sending: es
        ? "Comprueba las normas de tu país: en algunos, como España, el correo comercial suele exigir permiso previo, también a empresas."
        : "Check the rules in your country: some, such as Spain, usually require consent before a commercial email, even to a business.",
    },
    avoid,
    based_on_finding: finding !== null && basis === null,
  };
}
