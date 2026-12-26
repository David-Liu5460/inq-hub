import { DOC_FIELDS } from './docConfig.js';

/**
 * DoC 四条统一条款的固定默认译文（24 种目标语言），与「安全与合规」板块的固定译文同一机制：
 * 随代码发布，新建企业的预置配置直接带上，存量企业由迁移补齐；企业修改中文条款后仍走翻译队列。
 * 法规编号、标准编号、官方公报编号在各语言里保持原样，只翻译说明性文字。
 */
export const DOC_TRANSLATION_DEFAULTS = {
  en: {
    docResponsibility: 'This declaration of conformity is issued under the sole responsibility of the manufacturer.',
    docRegulations: 'Regulation (EU) 2023/1542 on batteries and waste batteries (OJ L 191, 28.7.2023, p. 1), in particular Articles 6–10, 12, 13 and 14 and Annex IX; RoHS Directive.',
    docStandards: 'IEC 62133-2; UN 38.3 (UN Manual of Tests and Criteria, subsection 38.3).',
    docNotifiedBody: 'Not applicable (Module A of Annex VIII: internal production control).',
  },
  de: {
    docResponsibility: 'Diese Konformitätserklärung wird ausschließlich in Verantwortung des Herstellers abgegeben.',
    docRegulations: 'Verordnung (EU) 2023/1542 über Batterien und Batterieabfälle (ABl. L 191 vom 28.7.2023, S. 1), insbesondere Artikel 6–10, 12, 13 und 14 sowie Anhang IX; RoHS-Richtlinie.',
    docStandards: 'IEC 62133-2; UN 38.3 (UN-Handbuch über Prüfungen und Kriterien, Abschnitt 38.3).',
    docNotifiedBody: 'Nicht zutreffend (Modul A nach Anhang VIII: interne Produktionskontrolle).',
  },
  fr: {
    docResponsibility: "La présente déclaration de conformité est établie sous la seule responsabilité du fabricant.",
    docRegulations: 'Règlement (UE) 2023/1542 relatif aux batteries et aux déchets de batteries (JO L 191 du 28.7.2023, p. 1), notamment les articles 6 à 10, 12, 13 et 14 et l\'annexe IX ; directive RoHS.',
    docStandards: "IEC 62133-2 ; UN 38.3 (Manuel d'épreuves et de critères des Nations Unies, section 38.3).",
    docNotifiedBody: 'Sans objet (module A de l\'annexe VIII : contrôle interne de la production).',
  },
  es: {
    docResponsibility: 'La presente declaración de conformidad se elabora bajo la exclusiva responsabilidad del fabricante.',
    docRegulations: 'Reglamento (UE) 2023/1542 relativo a las baterías y a los residuos de baterías (DOUE L 191, de 28.7.2023, p. 1), en particular los artículos 6 a 10, 12, 13 y 14 y el anexo IX; Directiva RoHS.',
    docStandards: 'IEC 62133-2; UN 38.3 (Manual de Pruebas y Criterios de las Naciones Unidas, apartado 38.3).',
    docNotifiedBody: 'No aplica (módulo A del anexo VIII: control interno de la producción).',
  },
  it: {
    docResponsibility: 'La presente dichiarazione di conformità è rilasciata sotto la esclusiva responsabilità del fabbricante.',
    docRegulations: 'Regolamento (UE) 2023/1542 relativo alle batterie e ai rifiuti di batterie (GU L 191 del 28.7.2023, pag. 1), in particolare gli articoli da 6 a 10, 12, 13 e 14 e l\'allegato IX; Direttiva RoHS.',
    docStandards: 'IEC 62133-2; UN 38.3 (Manuale delle Nazioni Unite relativo a prove e criteri, sottosezione 38.3).',
    docNotifiedBody: "Non applicabile (modulo A dell'allegato VIII: controllo interno della produzione).",
  },
  nl: {
    docResponsibility: 'Deze conformiteitsverklaring wordt afgegeven onder de uitsluitende verantwoordelijkheid van de fabrikant.',
    docRegulations: 'Verordening (EU) 2023/1542 betreffende batterijen en afvalbatterijen (PB L 191 van 28.7.2023, blz. 1), in het bijzonder de artikelen 6 tot en met 10, 12, 13 en 14 en bijlage IX; Richtlijn RoHS.',
    docStandards: 'IEC 62133-2; UN 38.3 (VN-handboek voor tests en criteria, subsectie 38.3).',
    docNotifiedBody: 'Niet van toepassing (module A van bijlage VIII: interne productiecontrole).',
  },
  pt: {
    docResponsibility: 'A presente declaração de conformidade é emitida sob a exclusiva responsabilidade do fabricante.',
    docRegulations: 'Regulamento (UE) 2023/1542 relativo às baterias e aos resíduos de baterias (JO L 191, de 28.7.2023, p. 1), nomeadamente os artigos 6.º a 10.º, 12.º, 13.º e 14.º e o anexo IX; Diretiva RoHS.',
    docStandards: 'IEC 62133-2; UN 38.3 (Manual de Ensaios e Critérios das Nações Unidas, subsecção 38.3).',
    docNotifiedBody: 'Não aplicável (módulo A do anexo VIII: controlo interno da produção).',
  },
  pl: {
    docResponsibility: 'Niniejsza deklaracja zgodności została wydana wyłącznie pod odpowiedzialność producenta.',
    docRegulations: 'Rozporządzenie (UE) 2023/1542 w sprawie baterii i odpadów pochodzących z baterii (Dz. Urz. UE L 191 z 28.7.2023, s. 1), w szczególności art. 6–10, 12, 13 i 14 oraz załącznik IX; dyrektywa RoHS.',
    docStandards: 'IEC 62133-2; UN 38.3 (Podręcznik badań i kryteriów ONZ, podrozdział 38.3).',
    docNotifiedBody: 'Nie dotyczy (moduł A załącznika VIII: wewnętrzna kontrola produkcji).',
  },
  sv: {
    docResponsibility: 'Denna försäkran om överensstämmelse utfärdas under tillverkarens ensamma ansvar.',
    docRegulations: 'Förordning (EU) 2023/1542 om batterier och batteriavfall (EUT L 191, 28.7.2023, s. 1), i synnerhet artiklarna 6–10, 12, 13 och 14 samt bilaga IX; direktiv RoHS.',
    docStandards: 'IEC 62133-2; UN 38.3 (FN:s handbok om provningar och kriterier, avsnitt 38.3).',
    docNotifiedBody: 'Ej tillämpligt (modul A i bilaga VIII: intern produktionskontroll).',
  },
  da: {
    docResponsibility: 'Denne overensstemmelseserklæring udstedes under producentens alene ansvar.',
    docRegulations: 'Forordning (EU) 2023/1542 om batterier og batteriaffald (EU-Tidende L 191, 28.7.2023, s. 1), navnlig artikel 6–10, 12, 13 og 14 og bilag IX; direktiv RoHS.',
    docStandards: "IEC 62133-2; UN 38.3 (FN's håndbog om prøvninger og kriterier, pkt. 38.3).",
    docNotifiedBody: 'Ikke relevant (modul A i bilag VIII: intern produktionskontrol).',
  },
  fi: {
    docResponsibility: 'Tämä vaatimuksenmukaisuusvakuutus annetaan valmistajan yksinomaisessa vastuussa.',
    docRegulations: 'Asetus (EU) 2023/1542 akkuja ja akkujätteitä koskevista säännöistä (EUVL L 191, 28.7.2023, s. 1), erityisesti artiklat 6–10, 12, 13 ja 14 sekä liite IX; direktiivi RoHS.',
    docStandards: 'IEC 62133-2; UN 38.3 (YK:n kokeita ja kriteereitä koskeva käsikirja, kohta 38.3).',
    docNotifiedBody: 'Ei sovellu (liite VIII moduuli A: sisäinen tuotantokontrolli).',
  },
  hr: {
    docResponsibility: 'Ova izjava o sukladnosti izdaje se pod isključivom odgovornošću proizvođača.',
    docRegulations: 'Uredba (EU) 2023/1542 o baterijama i otpadu od baterija (SL L 191, 28.7.2023, str. 1), posebno članci 6.–10., 12., 13. i 14. te Prilog IX.; Direktiva RoHS.',
    docStandards: 'IEC 62133-2; UN 38.3 (Priručnik Ujedinjenih naroda o ispitivanjima i kriterijima, odjeljak 38.3).',
    docNotifiedBody: 'Ne primjenjuje se (modul A Priloga VIII.: unutarnja kontrola proizvodnje).',
  },
  bg: {
    docResponsibility: 'Тази декларация за съответствие се издава под изключителната отговорност на производителя.',
    docRegulations: 'Регламент (ЕС) 2023/1542 относно батериите и отпадъците от батерии (ОВ L 191, 28.7.2023, стр. 1), по-специално членове 6–10, 12, 13 и 14 и Приложение IX; Директива RoHS.',
    docStandards: 'IEC 62133-2; UN 38.3 (Наръчник на ООН за изпитвания и критерии, подразделение 38.3).',
    docNotifiedBody: 'Не е приложимо (модул А от Приложение VIII: вътрешен производствен контрол).',
  },
  cs: {
    docResponsibility: 'Toto prohlášení o shodě vydává výhradně na odpovědnost výrobce.',
    docRegulations: 'Nařízení (EU) 2023/1542 o bateriích a odpadech z baterií (ÚŘ L 191, 28.7.2023, s. 1), zejména články 6–10, 12, 13 a 14 a příloha IX; směrnice RoHS.',
    docStandards: 'IEC 62133-2; UN 38.3 (Příručka OSN o zkouškách a kritériích, oddíl 38.3).',
    docNotifiedBody: 'Nevztahuje se (modul A přílohy VIII: interní kontrola výroby).',
  },
  et: {
    docResponsibility: 'Käesolev vastavusdeklaratsioon antakse välja ainult tootja vastutusel.',
    docRegulations: 'Määrus (EL) 2023/1542 patareide ja patareijäätmide kohta (EÜT L 191, 28.7.2023, lk 1), eelkõige artiklid 6–10, 12, 13 ja 14 ning lisa IX; direktiiv RoHS.',
    docStandards: 'IEC 62133-2; UN 38.3 (ÜRO katsete ja kriteeriumide käsiraamat, alajaotis 38.3).',
    docNotifiedBody: 'Ei kohaldata (Lisa VIII moodul A: sisemine tootmiskontroll).',
  },
  el: {
    docResponsibility: 'Η παρούσα δήλωση συμμόρφωσης εκδίδεται με αποκλειστική ευθύνη του κατασκευαστή.',
    docRegulations: 'Κανονισμός (ΕΕ) 2023/1542 για τις μπαταρίες και τα απόβλητα μπαταριών (ΕΕ L 191 της 28.7.2023, σ. 1), ιδίως τα άρθρα 6 έως 10, 12, 13 και 14 και το παράρτημα IX; οδηγία RoHS.',
    docStandards: 'IEC 62133-2; UN 38.3 (Εγχειρίδιο δοκιμών και κριτηρίων των ΗΕ, υποενότητα 38.3).',
    docNotifiedBody: 'Δεν εφαρμόζεται (ενότητα Α του παραρτήματος VIII: εσωτερικός έλεγχος παραγωγής).',
  },
  hu: {
    docResponsibility: 'E megfelelőségi nyilatkozat kizárólag a gyártó felelőssége mellett kerül kiadásra.',
    docRegulations: 'Az (EU) 2023/1542 rendelet az akkumulátorokról és az akkumulátorhulladékról (HL L 191., 2023.7.28., 1. o.), különösen a 6–10., 12., 13. és 14. cikk és a IX. melléklet; RoHS irányelv.',
    docStandards: 'IEC 62133-2; UN 38.3 (ENSZ vizsgálati és kritérium kézikönyve, 38.3. alszakasz).',
    docNotifiedBody: 'Nem alkalmazandó (a VIII. melléklet A modulja: belső gyártásellenőrzés).',
  },
  ga: {
    docResponsibility: 'Tá an fógra comhlíontachta seo eisithe faoi fhreagracht iomlán an déantóra.',
    docRegulations: 'Rialachán (AE) 2023/1542 maidir le cadhnraí agus dramhaíl chadhnraí (IO L 191, 28.7.2023, lch. 1), go háirithe Airteagal 6–10, 12, 13 agus 14 agus Anchinneán IX; Treoir RoHS.',
    docStandards: 'IEC 62133-2; UN 38.3 (Lámhleabhar Trialacha agus Critéar na Náisiún Aontaithe, foghrúp 38.3).',
    docNotifiedBody: "Ní baineann sé leis (Modul A d'Anchinneán VIII: rialú inmheánach táirgthe).",
  },
  lv: {
    docResponsibility: 'Šī atbilstības deklarācija ir izsniegta uz ražotāja paša atbildību.',
    docRegulations: 'Regula (ES) 2023/1542 par baterijām un akumulatoru atkritumiem (OV L 191, 2023.7.28., 1. lpp.), jo īpaši 6.–10., 12., 13. un 14. pants un IX pielikums; Direktīva RoHS.',
    docStandards: 'IEC 62133-2; UN 38.3 (ANO testu un kritēriju rokasgrāmata, 38.3. apakšpunkts).',
    docNotifiedBody: 'Nav piemērojama (VIII pielikuma A modulis: iekšējā ražošanas kontrole).',
  },
  lt: {
    docResponsibility: 'Ši atitikties deklaracija išduodama tik gamintojo atsakomybe.',
    docRegulations: 'Reglamentas (ES) 2023/1542 dėl baterijų ir iš jų atsirandančių atliekų (OL L 191, 2023 7 28, p. 1), ypač 6–10, 12, 13 ir 14 straipsniai ir IX priedas; Direktyva RoHS.',
    docStandards: 'IEC 62133-2; UN 38.3 (JT bandymų ir kriterijų vadovas, 38.3 skirsnis).',
    docNotifiedBody: 'Netaikoma (VIII priedo A modulis: vidinė gamybos kontrolė).',
  },
  mt: {
    docResponsibility: "Din id-dikjarazzjoni ta' konformità tinħareġ taħt ir-responsabilità sħiħa tal-manifattur.",
    docRegulations: 'Regolament (UE) 2023/1542 dwar il-batteriji u l-iskart ta\' batteriji (ĠU L 191, it-28.7.2023, p. 1), b\'mod partikolari l-Artikoli 6 sa 10, 12, 13 u 14 u l-Anness IX; Direttiva RoHS.',
    docStandards: 'IEC 62133-2; UN 38.3 (Manwal tan-Testijiet u l-Kriterji tan-NU, sott-qasam 38.3).',
    docNotifiedBody: 'Mhux applikabbli (Modulu A tal-Anness VIII: kontroll intern tal-produzzjoni).',
  },
  ro: {
    docResponsibility: 'Prezenta declarație de conformitate este elaborată sub responsabilitatea exclusivă a producătorului.',
    docRegulations: 'Regulamentul (UE) 2023/1542 privind bateriile și deșeurile de baterii (JO L 191, 28.7.2023, p. 1), în special articolele 6–10, 12, 13 și 14 și anexa IX; Directiva RoHS.',
    docStandards: 'IEC 62133-2; UN 38.3 (Manualul ONU privind testele și criteriile, subsecțiunea 38.3).',
    docNotifiedBody: 'Nu se aplică (Modulul A din anexa VIII: control intern al producției).',
  },
  sk: {
    docResponsibility: 'Toto vyhlásenie o zhode sa vydáva výhradne na zodpovednosť výrobcu.',
    docRegulations: 'Nariadenie (EÚ) 2023/1542 o batériách a odpade z batérií (Ú. v. EÚ L 191, 28.7.2023, s. 1), najmä články 6–10, 12, 13 a 14 a príloha IX; smernica RoHS.',
    docStandards: 'IEC 62133-2; UN 38.3 (Príručka OSN o skúškach a kritériách, oddiel 38.3).',
    docNotifiedBody: 'Netýka sa (modul A prílohy VIII: interná kontrola výroby).',
  },
  sl: {
    docResponsibility: 'Ta izjava o skladnosti se izda izključno na odgovornost proizvajalca.',
    docRegulations: 'Uredba (EU) 2023/1542 o baterijah in odpadnih baterijah (UL L 191, 28.7.2023, str. 1), zlasti členi 6–10, 12, 13 in 14 ter priloga IX; direktiva RoHS.',
    docStandards: 'IEC 62133-2; UN 38.3 (Priročnik ZN o preskusih in merilih, podtočka 38.3).',
    docNotifiedBody: 'Ne uporablja se (modul A priloge VIII: notranja kontrola proizvodnje).',
  },
  no: {
    docResponsibility: 'Denne samsvarserklæringen utstedes under produsentens eneansvar.',
    docRegulations: 'Forordning (EU) 2023/1542 om batterier og batteriavfall (EUT L 191, 28.7.2023, s. 1), særlig artiklene 6–10, 12, 13 og 14 og vedlegg IX; direktiv RoHS.',
    docStandards: 'IEC 62133-2; UN 38.3 (FNs håndbok om prøving og kriterier, punkt 38.3).',
    docNotifiedBody: 'Gjelder ikke (modul A i vedlegg VIII: intern produksjonskontroll).',
  },
};

/**
 * 把固定默认译文并入企业配置的译文：只补空缺，不覆盖已有译文（企业可能已经人工修改过）。
 * @param translations 企业配置现有的译文（语言 → 字段）
 * @param {string[]|null} [languages] 只处理这些语言；为 null 时处理全部有默认译文的语言
 */
export function mergeDocTranslationDefaults(translations, languages = null) {
  const result = { ...(translations || {}) };
  for (const [language, defaults] of Object.entries(DOC_TRANSLATION_DEFAULTS)) {
    if (languages && !languages.includes(language)) continue;
    const fields = { ...(result[language] || {}) };
    let changed = false;
    for (const field of DOC_FIELDS) {
      if (fields[field]) continue;
      fields[field] = defaults[field];
      changed = true;
    }
    if (changed) result[language] = fields;
  }
  return result;
}
