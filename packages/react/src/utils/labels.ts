// German, Canadian French and Spanish, following Slackwater’s app terminology.
const labels: Record<string, [string, string, string]> = {
  High: ["Hochwasser", "Haute", "Pleamar"],
  Low: ["Niedrigwasser", "Basse", "Bajamar"],
  Rising: ["Steigend", "Montante", "Subiendo"],
  Falling: ["Fallend", "Descendante", "Bajando"],
  Now: ["Jetzt", "Maintenant", "Ahora"],
  Range: ["Tidenhub", "Marnage", "Amplitud"],
  Sun: ["Sonne", "Soleil", "Sol"],
  Moon: ["Mond", "Lune", "Luna"],
  Sunrise: ["Sonnenaufgang", "Lever du soleil", "Amanecer"],
  Sunset: ["Sonnenuntergang", "Coucher du soleil", "Atardecer"],
  "New Moon": ["Neumond", "Nouvelle lune", "Luna nueva"],
  "Full Moon": ["Vollmond", "Pleine lune", "Luna llena"],
  "Waxing Gibbous": ["Zunehmender Dreiviertelmond", "Gibbeuse croissante", "Gibosa creciente"],
  "Waning Gibbous": ["Abnehmender Dreiviertelmond", "Gibbeuse décroissante", "Gibosa menguante"],
  "Waxing Crescent": ["Zunehmende Sichel", "Premier croissant", "Luna creciente"],
  "Waning Crescent": ["Abnehmende Sichel", "Dernier croissant", "Luna menguante"],
  "First Quarter": ["Erstes Viertel", "Premier quartier", "Cuarto creciente"],
  "Last Quarter": ["Letztes Viertel", "Dernier quartier", "Cuarto menguante"],
  "Spring tide": ["Springtide", "Marée de vive-eau", "Marea viva"],
  "Neap tide": ["Nipptide", "Marée de morte-eau", "Marea muerta"],
  "Perigean spring tide": [
    "Springtide im Perigäum",
    "Marée de vive-eau périgéenne",
    "Marea viva de perigeo",
  ],
  "Apogean neap tide": [
    "Nipptide im Apogäum",
    "Marée de morte-eau apogéenne",
    "Marea muerta de apogeo",
  ],
  "Perigean neap tide": [
    "Nipptide im Perigäum",
    "Marée de morte-eau périgéenne",
    "Marea muerta de perigeo",
  ],
  "Apogean spring tide": [
    "Springtide im Apogäum",
    "Marée de vive-eau apogéenne",
    "Marea viva de apogeo",
  ],
  "Perigean tide": ["Tide im Perigäum", "Marée périgéenne", "Marea de perigeo"],
  "Apogean tide": ["Tide im Apogäum", "Marée apogéenne", "Marea de apogeo"],
  "Fastest rise": ["Schnellster Anstieg", "Montée la plus rapide", "Subida más rápida"],
  "Fastest fall": ["Schnellster Abfall", "Descente la plus rapide", "Bajada más rápida"],
  Today: ["Heute", "Aujourd’hui", "Hoy"],
  Yesterday: ["Gestern", "Hier", "Ayer"],
  Tomorrow: ["Morgen", "Demain", "Mañana"],
  "High tide": ["Hochwasser", "Marée haute", "Pleamar"],
  "Low tide": ["Niedrigwasser", "Marée basse", "Bajamar"],
  "Fastest rising tide": [
    "Schnellster Wasseranstieg",
    "Marée montante la plus rapide",
    "Marea subiendo más rápido",
  ],
  "Fastest falling tide": [
    "Schnellster Wasserrückgang",
    "Marée descendante la plus rapide",
    "Marea bajando más rápido",
  ],
  "Return to now": ["Zurück zu jetzt", "Revenir à maintenant", "Volver a ahora"],
  "Tide timeline": ["Gezeitenverlauf", "Chronologie des marées", "Cronología de mareas"],
  "low to high": ["Niedrig- zu Hochwasser", "de basse mer à pleine mer", "de bajamar a pleamar"],
  "high to low": ["Hoch- zu Niedrigwasser", "de pleine mer à basse mer", "de pleamar a bajamar"],
  "beyond normal here": [
    "größer als hier üblich",
    "au-delà de la normale ici",
    "fuera de lo normal aquí",
  ],
  "{value}% lit": ["{value}% beleuchtet", "{value} % éclairée", "{value}% iluminada"],
  "the fortnight's biggest": [
    "Größter Tidenhub in 30 Tagen",
    "Marnage maximal sur 30 jours",
    "Mayor amplitud en 30 días",
  ],
  "Daily tide ranges": ["Täglicher Tidenhub", "Marnage quotidien", "Amplitud de marea diaria"],
  unavailable: ["nicht verfügbar", "indisponible", "no disponible"],
  "{value} daylight": ["{value} Tageslicht", "{value} de jour", "{value} de luz"],
  feet: ["Fuß", "pieds", "pies"],
  metres: ["Meter", "mètres", "metros"],
  "per hour": ["pro Stunde", "par heure", "por hora"],
  hr: ["h", "h", "h"],
  "live reading": ["Live-Messwert", "mesure en direct", "medición en directo"],
  in: ["in", "dans", "en"],
  "No tide predictions for this period.": [
    "Keine Gezeitenvorhersagen für diesen Zeitraum.",
    "Aucune prévision de marée pour cette période.",
    "No hay predicciones de mareas para este periodo.",
  ],
};

/** Translate only at display time. Event names also identify the icons and scrub targets. */
export function label(text: string, locale?: string): string {
  const language = locale?.split("-")[0].toLowerCase();
  const index = ["de", "fr", "es"].indexOf(language ?? "");
  return index < 0 ? text : (labels[text]?.[index] ?? text);
}
