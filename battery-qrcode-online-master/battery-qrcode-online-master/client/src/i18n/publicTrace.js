import traceExtended from './publicTraceExtended.js';

const en = {
  regulation: 'EU Battery Regulation Digital Passport', verified: 'Published record', id: 'Battery identification', productImages: 'Product images',
  overview: 'Overview',
  promote: 'Make your own',
  specs: 'Specifications', operating: 'Operating parameters', customSpecifications: 'Custom specifications', materials: 'Materials & chemical composition',
  environment: 'Environmental information', safety: 'Safety & end-of-life', compliance: 'Declaration of conformity', docDeclarations: 'Declaration of conformity documents',
  // 「安全与合规」合并面板：安全警告 / 废旧电池管理 / 有害物质的环境与健康影响 / 碳足迹核算说明 / 符合性声明
  safetyCompliance: 'Safety & compliance', environmentalImpact: 'Environmental & health impact of hazardous substances', carbonFootprintNote: 'Carbon footprint accounting notes',
  reports: 'Test reports & documents', manufacturer: 'Manufacturer', brand: 'Brand', model: 'Model', batch: 'Batch', order: 'Customer order',
  serialNo: 'Serial number', version: 'Information version', reportNo: 'Main report No.',
  category: 'Battery category', chemistry: 'Chemistry', date: 'Date of manufacture', place: 'Place of manufacture',
  weight: 'Weight', voltage: 'Nominal voltage', capacity: 'Rated capacity', energy: 'Rated energy', cycle: 'Cycle life',
  viewOnline: 'View online', download: 'Download', pdfLoadError: 'Unable to render this PDF. Try downloading it instead.', previewOnly: 'Preview only — download is not available', longTerm: 'No expiry set', expires: 'Valid until', noData: 'Not provided',
  dimensions: 'Dimensions', chargeCurrent: 'Standard charge current', dischargeCurrent: 'Standard discharge current',
  maxChargeCurrent: 'Max. charge current', maxDischargeCurrent: 'Max. discharge current',
  chargeCutoffVoltage: 'Charge cut-off voltage', dischargeCutoffVoltage: 'Discharge cut-off voltage', chargeTemp: 'Charging temperature',
  dischargeTemp: 'Discharging temperature', storageTemp: 'Storage temperature', thicknessExpansion: 'Thickness expansion',
  rawMaterials: 'Critical raw materials > 0.1%', noMaterials: 'No material composition declared.',
  hazardousSubstances: 'Hazardous substances (except Cd, Pb, Hg)', otherHazardousSubstances: 'Hazardous substances (except Pb, Cd, Hg)', extinguishingAgents: 'Extinguishing agents', carbonFootprint: 'Carbon footprint',
  recycled: 'Recycled', safetyWarning: 'Safety warning', wasteManagement: 'Waste battery prevention & management',
  recycledMetals: 'Recycled content (Co / Li / Ni / Pb)', carbonMethodology: 'Carbon footprint methodology', carbonDeclaration: 'Declaration',
  metalNames: { cobalt: 'Cobalt', lithium: 'Lithium', nickel: 'Nickel', lead: 'Lead' },
  methodologyLabels: { pefcr: 'PEFCR for batteries', iso14067: 'ISO 14067', ghg_protocol: 'GHG Protocol Product Standard', iso14040_44: 'ISO 14040/14044 LCA', other: 'Other' },
  testReport: 'Test report', expired: 'EXPIRED', noDocuments: 'No public documents attached.',
  loading: 'Verifying battery digital passport…', errorTitle: 'Trace record unavailable', unavailable: 'Trace information unavailable',
  subscriptionExpiredTitle: 'Service expired', subscriptionExpired: 'This company\'s trial or membership has expired. Access resumes once the plan is activated or renewed.',
  consult: 'Contact us', leadTitle: 'Product inquiry', leadSubtitle: 'Leave your contact details and the manufacturer will follow up.',
  leadName: 'Your name', leadEmail: 'Email', leadPhone: 'Phone (optional)', leadCompany: 'Company (optional)',
  leadMessage: 'Inquiry details', leadSubmit: 'Submit inquiry', leadSuccess: 'Inquiry submitted. We will contact you soon.',
  leadEmailInvalid: 'Please enter an email containing @', leadPhoneInvalid: 'Phone may contain digits, -, +, spaces and parentheses',
  leadUnavailable: 'Online inquiry is not available for this company yet.',
  footer: 'Compliant with EU Battery Regulation (EU) 2023/1542',
};

const zh = {
  regulation: '欧盟电池法规数字档案', verified: '已发布档案', id: '电池识别', specs: '规格参数', operating: '运行参数', customSpecifications: '自定义规格', productImages: '产品图片',
  overview: '信息总览',
  promote: '我要制作',
  promoBarText: '立即注册，制作同款「一池一码」电池追溯网页',
  promoBarAction: '点这里立即注册', promoBarClose: '关闭',
  materials: '材料与化学组成', environment: '环境信息', safety: '安全与回收', compliance: '合规声明', docDeclarations: '符合性声明文件（DOC）', reports: '检测报告与文件',
  safetyCompliance: '安全与合规', environmentalImpact: '有害物质的环境与健康影响', carbonFootprintNote: '碳足迹核算说明',
  manufacturer: '制造商', brand: '品牌', model: '型号', batch: '生产批次', order: '客户单号', category: '电池类别', chemistry: '化学体系',
  serialNo: '序列号', version: '信息版本', reportNo: '主报告编号',
  date: '制造日期', place: '制造地点', weight: '重量', voltage: '标称电压', capacity: '额定容量', energy: '额定能量',
  cycle: '循环寿命', viewOnline: '在线查看', download: '下载', pdfLoadError: '无法渲染此 PDF，请下载后查看。', previewOnly: '仅在线预览，不提供下载', longTerm: '长期有效', expires: '有效期至', noData: '未提供', dimensions: '尺寸',
  chargeCurrent: '标准充电电流', dischargeCurrent: '标准放电电流', maxChargeCurrent: '最大充电电流',
  maxDischargeCurrent: '最大放电电流', chargeCutoffVoltage: '充电截止电压', dischargeCutoffVoltage: '放电截止电压',
  chargeTemp: '充电温度', dischargeTemp: '放电温度', storageTemp: '储存温度',
  thicknessExpansion: '厚度膨胀', rawMaterials: '关键原材料（含量大于 0.1%）', noMaterials: '未声明材料组成。',
  hazardousSubstances: '有害物质（除镉铅汞外）', otherHazardousSubstances: '有害物质（除铅镉汞以外）', extinguishingAgents: '适用灭火剂', carbonFootprint: '碳足迹', recycled: '再生',
  recycledMetals: '钴锂镍铅再生料比例', carbonMethodology: '碳足迹核算方法学', carbonDeclaration: '声明版本',
  metalNames: { cobalt: '钴', lithium: '锂', nickel: '镍', lead: '铅' },
  methodologyLabels: { pefcr: 'PEFCR 电池产品环境足迹类别规则', iso14067: 'ISO 14067 产品碳足迹', ghg_protocol: 'GHG Protocol 产品标准', iso14040_44: 'ISO 14040/14044 生命周期评价', other: '其他' },
  safetyWarning: '安全警告', wasteManagement: '废旧电池预防与管理',
  testReport: '检测报告', expired: '已过期', noDocuments: '暂未公开附件。', loading: '正在验证电池数字档案…',
  errorTitle: '无法查看该追溯档案', unavailable: '追溯信息不可用',
  subscriptionExpiredTitle: '服务已到期', subscriptionExpired: '该企业的试用或会员服务已到期，开通或续费后即可恢复访问此电池护照。',
  consult: '立即咨询', leadTitle: '产品咨询', leadSubtitle: '留下您的联系方式，企业将在收到线索后尽快与您联系。',
  leadName: '联系人姓名', leadEmail: '联系邮箱', leadPhone: '联系电话（选填）', leadCompany: '企业名称（选填）',
  leadMessage: '咨询内容', leadSubmit: '提交咨询', leadSuccess: '咨询已提交，我们会尽快与您联系。',
  leadEmailInvalid: '请输入包含 @ 的邮箱', leadPhoneInvalid: '电话只能包含数字、-、+、空格和括号',
  leadUnavailable: '该企业暂未开放在线咨询，请通过页面中的企业联系方式联系。',
  footer: '符合欧盟电池法规 (EU) 2023/1542',
};

const core = {
  de: { regulation: 'Digitaler Batteriepass nach EU-Batterieverordnung', verified: 'Veröffentlichter Datensatz', id: 'Batterie-Identifikation', specs: 'Technische Daten', operating: 'Betriebsparameter', materials: 'Materialien und chemische Zusammensetzung', environment: 'Umweltinformationen', safety: 'Sicherheit und Recycling', compliance: 'Konformitätserklärung', docDeclarations: 'Konformitätserklärung (Dokumente)', reports: 'Prüfberichte und Dokumente', manufacturer: 'Hersteller', model: 'Modell', batch: 'Charge', category: 'Batteriekategorie', chemistry: 'Chemie', date: 'Herstellungsdatum', place: 'Herstellungsort', weight: 'Gewicht', voltage: 'Nennspannung', capacity: 'Nennkapazität', energy: 'Nennenergie', cycle: 'Zykluslebensdauer', viewOnline: 'Dokument ansehen', noData: 'Nicht angegeben' },
  fr: { regulation: 'Passeport numérique de batterie selon le règlement UE', verified: 'Dossier publié', id: 'Identification de la batterie', specs: 'Caractéristiques', operating: 'Paramètres de fonctionnement', materials: 'Matériaux et composition chimique', environment: 'Informations environnementales', safety: 'Sécurité et fin de vie', compliance: 'Déclaration de conformité', docDeclarations: 'Documents de déclaration de conformité', reports: 'Rapports d’essai et documents', manufacturer: 'Fabricant', model: 'Modèle', batch: 'Lot', category: 'Catégorie de batterie', chemistry: 'Chimie', date: 'Date de fabrication', place: 'Lieu de fabrication', weight: 'Poids', voltage: 'Tension nominale', capacity: 'Capacité nominale', energy: 'Énergie nominale', cycle: 'Durée de vie en cycles', viewOnline: 'Voir le document', noData: 'Non renseigné' },
  es: { regulation: 'Pasaporte digital de batería del Reglamento de la UE', verified: 'Registro publicado', id: 'Identificación de la batería', specs: 'Especificaciones', operating: 'Parámetros de funcionamiento', materials: 'Materiales y composición química', environment: 'Información ambiental', safety: 'Seguridad y fin de vida útil', compliance: 'Declaración de conformidad', docDeclarations: 'Documentos de declaración de conformidad', reports: 'Informes de ensayo y documentos', manufacturer: 'Fabricante', model: 'Modelo', batch: 'Lote', category: 'Categoría de batería', chemistry: 'Química', date: 'Fecha de fabricación', place: 'Lugar de fabricación', weight: 'Peso', voltage: 'Tensión nominal', capacity: 'Capacidad nominal', energy: 'Energía nominal', cycle: 'Vida útil en ciclos', viewOnline: 'Ver documento', noData: 'No facilitado' },
  it: { regulation: 'Passaporto digitale della batteria secondo il regolamento UE', verified: 'Scheda pubblicata', id: 'Identificazione della batteria', specs: 'Specifiche', operating: 'Parametri operativi', materials: 'Materiali e composizione chimica', environment: 'Informazioni ambientali', safety: 'Sicurezza e fine vita', compliance: 'Dichiarazione di conformità', docDeclarations: 'Documenti di dichiarazione di conformità', reports: 'Rapporti di prova e documenti', manufacturer: 'Produttore', model: 'Modello', batch: 'Lotto', category: 'Categoria della batteria', chemistry: 'Chimica', date: 'Data di produzione', place: 'Luogo di produzione', weight: 'Peso', voltage: 'Tensione nominale', capacity: 'Capacità nominale', energy: 'Energia nominale', cycle: 'Ciclo di vita', viewOnline: 'Visualizza documento', noData: 'Non fornito' },
  nl: { regulation: 'Digitaal batterijpaspoort volgens de EU-batterijverordening', verified: 'Gepubliceerd dossier', id: 'Batterij-identificatie', specs: 'Specificaties', operating: 'Bedrijfsparameters', materials: 'Materialen en chemische samenstelling', environment: 'Milieugegevens', safety: 'Veiligheid en einde levensduur', compliance: 'Conformiteitsverklaring', docDeclarations: 'Documenten conformiteitsverklaring', reports: 'Testrapporten en documenten', manufacturer: 'Fabrikant', model: 'Model', batch: 'Batch', category: 'Batterijcategorie', chemistry: 'Chemie', date: 'Productiedatum', place: 'Productieplaats', weight: 'Gewicht', voltage: 'Nominale spanning', capacity: 'Nominale capaciteit', energy: 'Nominale energie', cycle: 'Levensduur in cycli', viewOnline: 'Document bekijken', noData: 'Niet opgegeven' },
  pt: { regulation: 'Passaporte digital da bateria do Regulamento da UE', verified: 'Registo publicado', id: 'Identificação da bateria', specs: 'Especificações', operating: 'Parâmetros de funcionamento', materials: 'Materiais e composição química', environment: 'Informação ambiental', safety: 'Segurança e fim de vida', compliance: 'Declaração de conformidade', docDeclarations: 'Documentos da declaração de conformidade', reports: 'Relatórios de ensaio e documentos', manufacturer: 'Fabricante', model: 'Modelo', batch: 'Lote', category: 'Categoria da bateria', chemistry: 'Química', date: 'Data de fabrico', place: 'Local de fabrico', weight: 'Peso', voltage: 'Tensão nominal', capacity: 'Capacidade nominal', energy: 'Energia nominal', cycle: 'Vida útil em ciclos', viewOnline: 'Ver documento', noData: 'Não fornecido' },
  pl: { regulation: 'Cyfrowy paszport baterii zgodnie z rozporządzeniem UE', verified: 'Opublikowany rekord', id: 'Identyfikacja baterii', specs: 'Specyfikacja', operating: 'Parametry pracy', materials: 'Materiały i skład chemiczny', environment: 'Informacje środowiskowe', safety: 'Bezpieczeństwo i koniec użytkowania', compliance: 'Deklaracja zgodności', docDeclarations: 'Dokumenty deklaracji zgodności', reports: 'Raporty z badań i dokumenty', manufacturer: 'Producent', model: 'Model', batch: 'Partia', category: 'Kategoria baterii', chemistry: 'Chemia', date: 'Data produkcji', place: 'Miejsce produkcji', weight: 'Masa', voltage: 'Napięcie znamionowe', capacity: 'Pojemność znamionowa', energy: 'Energia znamionowa', cycle: 'Żywotność cyklowa', viewOnline: 'Zobacz dokument', noData: 'Nie podano' },
  sv: { regulation: 'Digitalt batteripass enligt EU:s batteriförordning', verified: 'Publicerad post', id: 'Batteriidentifiering', specs: 'Specifikationer', operating: 'Driftparametrar', materials: 'Material och kemisk sammansättning', environment: 'Miljöinformation', safety: 'Säkerhet och livslängd', compliance: 'Försäkran om överensstämmelse', docDeclarations: 'Dokument för överensstämmelsesförklaring', reports: 'Testrapporter och dokument', manufacturer: 'Tillverkare', model: 'Modell', batch: 'Batch', category: 'Batterikategori', chemistry: 'Kemi', date: 'Tillverkningsdatum', place: 'Tillverkningsort', weight: 'Vikt', voltage: 'Märkspänning', capacity: 'Märkkapacitet', energy: 'Märkenergi', cycle: 'Cykellivslängd', viewOnline: 'Visa dokument', noData: 'Ej angivet' },
  da: { regulation: 'Digitalt batteripas efter EU-batteriforordningen', verified: 'Offentliggjort registrering', id: 'Batteriidentifikation', specs: 'Specifikationer', operating: 'Driftsparametre', materials: 'Materialer og kemisk sammensætning', environment: 'Miljøoplysninger', safety: 'Sikkerhed og bortskaffelse', compliance: 'Overensstemmelseserklæring', docDeclarations: 'Dokumenter for overensstemmelseserklæring', reports: 'Testrapporter og dokumenter', manufacturer: 'Producent', model: 'Model', batch: 'Batch', category: 'Batterikategori', chemistry: 'Kemi', date: 'Fremstillingsdato', place: 'Fremstillingssted', weight: 'Vægt', voltage: 'Nominel spænding', capacity: 'Nominel kapacitet', energy: 'Nominel energi', cycle: 'Cykluslevetid', viewOnline: 'Se dokument', noData: 'Ikke angivet' },
  fi: { regulation: 'EU-paristoasetuksen digitaalinen paristopassi', verified: 'Julkaistu tietue', id: 'Pariston tunnistetiedot', specs: 'Tekniset tiedot', operating: 'Käyttöparametrit', materials: 'Materiaalit ja kemiallinen koostumus', environment: 'Ympäristötiedot', safety: 'Turvallisuus ja käytöstä poisto', compliance: 'Vaatimustenmukaisuusvakuutus', docDeclarations: 'Vaatimustenmukaisuusvakuutuksen asiakirjat', reports: 'Testiraportit ja asiakirjat', manufacturer: 'Valmistaja', model: 'Malli', batch: 'Erä', category: 'Paristoluokka', chemistry: 'Kemia', date: 'Valmistuspäivä', place: 'Valmistuspaikka', weight: 'Paino', voltage: 'Nimellisjännite', capacity: 'Nimelliskapasiteetti', energy: 'Nimellisenergia', cycle: 'Käyttöikä sykleinä', viewOnline: 'Näytä asiakirja', noData: 'Ei ilmoitettu' },
  hr: { regulation: 'Digitalni putovnica baterije prema Uredbi EU', verified: 'Objavljeni zapis', id: 'Identifikacija baterije', specs: 'Specifikacije', operating: 'Radni parametri', materials: 'Materijali i kemijski sastav', environment: 'Informacije o okolišu', safety: 'Sigurnost i kraj životnog vijeka', compliance: 'Izjava o sukladnosti', docDeclarations: 'Dokumenti izjave o sukladnosti', reports: 'Izvješća o ispitivanju i dokumenti', manufacturer: 'Proizvođač', model: 'Model', batch: 'Serija', category: 'Kategorija baterije', chemistry: 'Kemija', date: 'Datum proizvodnje', place: 'Mjesto proizvodnje', weight: 'Težina', voltage: 'Nazivni napon', capacity: 'Nazivni kapacitet', energy: 'Nazivna energija', cycle: 'Životni vijek u ciklusima', viewOnline: 'Pogledaj dokument', noData: 'Nije navedeno' },
  bg: { regulation: 'Цифров паспорт на батерията по Регламент ЕС', verified: 'Публикуван запис', id: 'Идентификация на батерията', specs: 'Спецификации', operating: 'Работни параметри', materials: 'Материали и химичен състав', environment: 'Екологична информация', safety: 'Безопасност и край на експлоатация', compliance: 'Декларация за съответствие', docDeclarations: 'Документи за декларацията за съответствие', reports: 'Доклади от изпитвания и документи', manufacturer: 'Производител', model: 'Модел', batch: 'Партида', category: 'Категория батерия', chemistry: 'Химичен състав', date: 'Дата на производство', place: 'Място на производство', weight: 'Тегло', voltage: 'Номинално напрежение', capacity: 'Номинален капацитет', energy: 'Номинална енергия', cycle: 'Живот в цикли', viewOnline: 'Преглед на документа', noData: 'Не е посочено' },
  cs: { regulation: 'Digitální pas baterie podle nařízení EU', verified: 'Publikovaný záznam', id: 'Identifikace baterie', specs: 'Specifikace', operating: 'Provozní parametry', materials: 'Materiály a chemické složení', environment: 'Informace o životním prostředí', safety: 'Bezpečnost a konec životnosti', compliance: 'Prohlášení o shodě', docDeclarations: 'Dokumenty prohlášení o shodě', reports: 'Zkušební zprávy a dokumenty', manufacturer: 'Výrobce', model: 'Model', batch: 'Šarže', category: 'Kategorie baterie', chemistry: 'Chemie', date: 'Datum výroby', place: 'Místo výroby', weight: 'Hmotnost', voltage: 'Jmenovité napětí', capacity: 'Jmenovitá kapacita', energy: 'Jmenovitá energie', cycle: 'Životnost v cyklech', viewOnline: 'Zobrazit dokument', noData: 'Neuvedeno' },
  et: { regulation: 'EL-i patareimääruse digitaalne patareipass', verified: 'Avaldatud kirje', id: 'Patarei identifitseerimine', specs: 'Tehnilised andmed', operating: 'Tööparameetrid', materials: 'Materjalid ja keemiline koostis', environment: 'Keskkonnateave', safety: 'Ohutus ja kasutuse lõpp', compliance: 'Vastavusdeklaratsioon', docDeclarations: 'Vastavusdeklaratsiooni dokumendid', reports: 'Katseprotokollid ja dokumendid', manufacturer: 'Tootja', model: 'Mudel', batch: 'Partii', category: 'Patarei kategooria', chemistry: 'Keemia', date: 'Valmistamise kuupäev', place: 'Valmistamise koht', weight: 'Kaal', voltage: 'Nimipinge', capacity: 'Nimimaht', energy: 'Nimienergia', cycle: 'Tsüklite arv', viewOnline: 'Vaata dokumenti', noData: 'Pole esitatud' },
  el: { regulation: 'Ψηφιακό διαβατήριο μπαταρίας κανονισμού ΕΕ', verified: 'Δημοσιευμένη εγγραφή', id: 'Ταυτοποίηση μπαταρίας', specs: 'Προδιαγραφές', operating: 'Παράμετροι λειτουργίας', materials: 'Υλικά και χημική σύνθεση', environment: 'Περιβαλλοντικές πληροφορίες', safety: 'Ασφάλεια και τέλος κύκλου ζωής', compliance: 'Δήλωση συμμόρφωσης', docDeclarations: 'Έγγραφα δήλωσης συμμόρφωσης', reports: 'Εκθέσεις δοκιμών και έγγραφα', manufacturer: 'Κατασκευαστής', model: 'Μοντέλο', batch: 'Παρτίδα', category: 'Κατηγορία μπαταρίας', chemistry: 'Χημεία', date: 'Ημερομηνία κατασκευής', place: 'Τόπος κατασκευής', weight: 'Βάρος', voltage: 'Ονομαστική τάση', capacity: 'Ονομαστική χωρητικότητα', energy: 'Ονομαστική ενέργεια', cycle: 'Διάρκεια ζωής σε κύκλους', viewOnline: 'Προβολή εγγράφου', noData: 'Δεν δηλώθηκε' },
  hu: { regulation: 'Digitális akkumulátor-útlevél az EU rendelete szerint', verified: 'Közzétett nyilvántartás', id: 'Akkumulátor-azonosítás', specs: 'Műszaki adatok', operating: 'Üzemi paraméterek', materials: 'Anyagok és kémiai összetétel', environment: 'Környezeti információk', safety: 'Biztonság és élettartam vége', compliance: 'Megfelelőségi nyilatkozat', docDeclarations: 'Megfelelőségi nyilatkozat dokumentumai', reports: 'Vizsgálati jelentések és dokumentumok', manufacturer: 'Gyártó', model: 'Modell', batch: 'Tétel', category: 'Akkumulátor-kategória', chemistry: 'Kémia', date: 'Gyártás dátuma', place: 'Gyártás helye', weight: 'Tömeg', voltage: 'Névleges feszültség', capacity: 'Névleges kapacitás', energy: 'Névleges energia', cycle: 'Ciklusélettartam', viewOnline: 'Dokumentum megtekintése', noData: 'Nincs megadva' },
  ga: { regulation: 'Pas digiteach ceallraí de réir Rialachán an AE', verified: 'Taifead foilsithe', id: 'Aithint na ceallraí', specs: 'Sonraíochtaí', operating: 'Paraiméadair oibriúcháin', materials: 'Ábhair agus comhdhéanamh ceimiceach', environment: 'Faisnéis chomhshaoil', safety: 'Sábháilteacht agus deireadh saoil', compliance: 'Dearbhú comhréireachta', docDeclarations: 'Doiciméad dearbhú comhréireachta', reports: 'Tuarascálacha tástála agus doiciméid', manufacturer: 'Déantóir', model: 'Múnla', batch: 'Baicse', category: 'Catagóir ceallraí', chemistry: 'Ceimic', date: 'Dáta déantúsaíochta', place: 'Ionad déantúsaíochta', weight: 'Meáchan', voltage: 'Voltas ainmniúil', capacity: 'Toilleadh ainmniúil', energy: 'Fuinneamh ainmniúil', cycle: 'Saolré timthriallta', viewOnline: 'Féach ar an doiciméad', noData: 'Níl sé curtha ar fáil' },
  lv: { regulation: 'Digitālais akumulatora pase saskaņā ar ES regulu', verified: 'Publicēts ieraksts', id: 'Akumulatora identifikācija', specs: 'Specifikācijas', operating: 'Ekspluatācijas parametri', materials: 'Materiāli un ķīmiskais sastāvs', environment: 'Vides informācija', safety: 'Drošība un kalpošanas beigas', compliance: 'Atbilstības deklarācija', docDeclarations: 'Atbilstības deklarācijas dokumenti', reports: 'Pārbaudes ziņojumi un dokumenti', manufacturer: 'Ražotājs', model: 'Modelis', batch: 'Partija', category: 'Akumulatora kategorija', chemistry: 'Ķīmija', date: 'Ražošanas datums', place: 'Ražošanas vieta', weight: 'Svars', voltage: 'Nominālais spriegums', capacity: 'Nominālā ietilpība', energy: 'Nominālā enerģija', cycle: 'Ciklu kalpošanas laiks', viewOnline: 'Skatīt dokumentu', noData: 'Nav norādīts' },
  lt: { regulation: 'Skaitmeninis baterijos pasas pagal ES reglamentą', verified: 'Publikuotas įrašas', id: 'Baterijos identifikavimas', specs: 'Specifikacijos', operating: 'Eksploatavimo parametrai', materials: 'Medžiagos ir cheminė sudėtis', environment: 'Aplinkosauginė informacija', safety: 'Sauga ir naudojimo pabaiga', compliance: 'Atitikties deklaracija', docDeclarations: 'Atitikties deklaracijos dokumentai', reports: 'Bandymų ataskaitos ir dokumentai', manufacturer: 'Gamintojas', model: 'Modelis', batch: 'Partija', category: 'Baterijos kategorija', chemistry: 'Chemija', date: 'Pagaminimo data', place: 'Pagaminimo vieta', weight: 'Svoris', voltage: 'Vardinė įtampa', capacity: 'Vardinė talpa', energy: 'Vardinė energija', cycle: 'Ciklų tarnavimo laikas', viewOnline: 'Peržiūrėti dokumentą', noData: 'Nenurodyta' },
  mt: { regulation: 'Passaport diġitali tal-batterija tar-Regolament tal-UE', verified: 'Rekord ippubblikat', id: 'Identifikazzjoni tal-batterija', specs: 'Speċifikazzjonijiet', operating: 'Parametri operattivi', materials: 'Materjali u kompożizzjoni kimika', environment: 'Informazzjoni ambjentali', safety: 'Sigurtà u tmiem il-ħajja', compliance: 'Dikjarazzjoni ta’ konformità', docDeclarations: 'Dokumenti tad-dikjarazzjoni ta’ konformità', reports: 'Rapporti tat-test u dokumenti', manufacturer: 'Manifattur', model: 'Mudell', batch: 'Lott', category: 'Kategorija tal-batterija', chemistry: 'Kimika', date: 'Data tal-manifattura', place: 'Post tal-manifattura', weight: 'Piż', voltage: 'Vultaġġ nominali', capacity: 'Kapaċità nominali', energy: 'Enerġija nominali', cycle: 'Ħajja f’ċikli', viewOnline: 'Ara d-dokument', noData: 'Mhux ipprovdut' },
  ro: { regulation: 'Pașaport digital al bateriei conform Regulamentului UE', verified: 'Înregistrare publicată', id: 'Identificarea bateriei', specs: 'Specificații', operating: 'Parametri de funcționare', materials: 'Materiale și compoziție chimică', environment: 'Informații de mediu', safety: 'Siguranță și sfârșitul duratei de viață', compliance: 'Declarație de conformitate', docDeclarations: 'Documentele declarației de conformitate', reports: 'Rapoarte de testare și documente', manufacturer: 'Producător', model: 'Model', batch: 'Lot', category: 'Categorie baterie', chemistry: 'Chimie', date: 'Data fabricației', place: 'Locul fabricației', weight: 'Greutate', voltage: 'Tensiune nominală', capacity: 'Capacitate nominală', energy: 'Energie nominală', cycle: 'Durată de viață în cicluri', viewOnline: 'Vezi documentul', noData: 'Nespecificat' },
  sk: { regulation: 'Digitálny pas batérie podľa nariadenia EÚ', verified: 'Publikovaný záznam', id: 'Identifikácia batérie', specs: 'Špecifikácie', operating: 'Prevádzkové parametre', materials: 'Materiály a chemické zloženie', environment: 'Informácie o životnom prostredí', safety: 'Bezpečnosť a koniec životnosti', compliance: 'Vyhlásenie o zhode', docDeclarations: 'Dokumenty vyhlásenia o zhode', reports: 'Skúšobné správy a dokumenty', manufacturer: 'Výrobca', model: 'Model', batch: 'Šarža', category: 'Kategória batérie', chemistry: 'Chémia', date: 'Dátum výroby', place: 'Miesto výroby', weight: 'Hmotnosť', voltage: 'Menovité napätie', capacity: 'Menovitá kapacita', energy: 'Menovitá energia', cycle: 'Životnosť v cykloch', viewOnline: 'Zobraziť dokument', noData: 'Neuvedené' },
  sl: { regulation: 'Digitalni potni list baterije po uredbi EU', verified: 'Objavljen zapis', id: 'Identifikacija baterije', specs: 'Specifikacije', operating: 'Obratovalni parametri', materials: 'Materiali in kemijska sestava', environment: 'Okoljske informacije', safety: 'Varnost in konec življenjske dobe', compliance: 'Izjava o skladnosti', docDeclarations: 'Dokumenti izjave o skladnosti', reports: 'Poročila o preskusih in dokumenti', manufacturer: 'Proizvajalec', model: 'Model', batch: 'Serija', category: 'Kategorija baterije', chemistry: 'Kemija', date: 'Datum izdelave', place: 'Kraj izdelave', weight: 'Teža', voltage: 'Nazivna napetost', capacity: 'Nazivna zmogljivost', energy: 'Nazivna energija', cycle: 'Življenjska doba v ciklih', viewOnline: 'Poglej dokument', noData: 'Ni navedeno' },
  no: { regulation: 'Digitalt batteripass etter EUs batteriforordning', verified: 'Publisert oppføring', id: 'Batteriidentifikasjon', specs: 'Spesifikasjoner', operating: 'Driftsparametere', materials: 'Materialer og kjemisk sammensetning', environment: 'Miljøinformasjon', safety: 'Sikkerhet og end-of-life', compliance: 'Samsvarserklæring', docDeclarations: 'Dokumenter for samsvarserklæring', reports: 'Testrapporter og dokumenter', manufacturer: 'Produsent', model: 'Modell', batch: 'Batch', category: 'Batterikategori', chemistry: 'Kjemi', date: 'Produksjonsdato', place: 'Produksjonssted', weight: 'Vekt', voltage: 'Nominell spenning', capacity: 'Nominell kapasitet', energy: 'Nominell energi', cycle: 'Levetid i sykluser', viewOnline: 'Vis dokument', noData: 'Ikke oppgitt' },
};

const contactPersonLabels = {
  en: 'Contact person', zh: '联系人', de: 'Ansprechpartner', fr: 'Contact', es: 'Persona de contacto',
  it: 'Referente', nl: 'Contactpersoon', pt: 'Pessoa de contacto', pl: 'Osoba kontaktowa', cs: 'Kontaktní osoba',
  sk: 'Kontaktná osoba', sl: 'Kontaktna oseba', hu: 'Kapcsolattartó', ro: 'Persoană de contact', bg: 'Лице за контакт',
  el: 'Υπεύθυνος επικοινωνίας', hr: 'Kontakt osoba', da: 'Kontaktperson', sv: 'Kontaktperson', fi: 'Yhteyshenkilö',
  et: 'Kontaktisik', lv: 'Kontaktpersona', lt: 'Kontaktinis asmuo', ga: 'Duine teagmhála', mt: 'Persuna ta’ kuntatt', no: 'Kontaktperson',
};

const postalCodeLabels = {
  en: 'Postal code', zh: '邮编', de: 'Postleitzahl', fr: 'Code postal', es: 'Código postal',
  it: 'CAP', nl: 'Postcode', pt: 'Código postal', pl: 'Kod pocztowy', cs: 'PSČ',
  sk: 'PSČ', sl: 'Poštna številka', hu: 'Irányítószám', ro: 'Cod poștal', bg: 'Пощенски код',
  el: 'Ταχυδρομικός κώδικας', hr: 'Poštanski broj', da: 'Postnummer', sv: 'Postnummer', fi: 'Postinumero',
  et: 'Postindeks', lv: 'Pasta kods', lt: 'Pašto kodas', ga: 'Cód poist', mt: 'Kod tal-post', no: 'Postnummer',
};

/** 「安全与合规」合并面板的标题与两个子标题（其余语种回退英文）。键为 [面板标题, 有害物质的环境与健康影响, 碳足迹核算说明]。 */
const safetyComplianceLabels = {
  de: ['Sicherheit & Compliance', 'Umwelt- und Gesundheitsauswirkungen gefährlicher Stoffe', 'Erläuterung zur CO₂-Fußabdruck-Bilanzierung'],
  fr: ['Sécurité et conformité', 'Impacts environnementaux et sanitaires des substances dangereuses', 'Notes sur le calcul de l’empreinte carbone'],
  es: ['Seguridad y cumplimiento', 'Impactos ambientales y sanitarios de las sustancias peligrosas', 'Notas sobre el cálculo de la huella de carbono'],
  it: ['Sicurezza e conformità', 'Impatti ambientali e sanitari delle sostanze pericolose', 'Note sul calcolo dell’impronta di carbonio'],
  nl: ['Veiligheid en naleving', 'Milieu- en gezondheidseffecten van gevaarlijke stoffen', 'Toelichting op de CO₂-voetafdrukberekening'],
  pt: ['Segurança e conformidade', 'Impactos ambientais e na saúde das substâncias perigosas', 'Notas sobre o cálculo da pegada de carbono'],
  pl: ['Bezpieczeństwo i zgodność', 'Wpływ niebezpiecznych substancji na środowisko i zdrowie', 'Objaśnienie obliczania śladu węglowego'],
  sv: ['Säkerhet och efterlevnad', 'Miljö- och hälsoeffekter av farliga ämnen', 'Anmärkningar om beräkning av koldioxidavtryck'],
  da: ['Sikkerhed og overholdelse', 'Miljø- og sundhedsmæssige påvirkninger fra farlige stoffer', 'Noter om beregning af CO₂-aftryk'],
  fi: ['Turvallisuus ja vaatimustenmukaisuus', 'Vaarallisten aineiden ympäristö- ja terveysvaikutukset', 'Huomiot hiilijalanjäljen laskennasta'],
  no: ['Sikkerhet og samsvar', 'Miljø- og helsepåvirkninger fra farlige stoffer', 'Merknader om beregning av karbonavtrykk'],
  hr: ['Sigurnost i sukladnost', 'Utjecaj opasnih tvari na okoliš i zdravlje', 'Napomene o izračunu ugljičnog otiska'],
  bg: ['Безопасност и съответствие', 'Въздействие на опасните вещества върху околната среда и здравето', 'Бележки относно изчисляването на въглеродния отпечатък'],
  cs: ['Bezpečnost a shoda', 'Environmentální a zdravotní dopady nebezpečných látek', 'Poznámky k výpočtu uhlíkové stopy'],
  sk: ['Bezpečnosť a súlad', 'Environmentálne a zdravotné dopady nebezpečných látok', 'Poznámky k výpočtu uhlíkovej stopy'],
  sl: ['Varnost in skladnost', 'Vplivi nevarnih snovi na okolje in zdravje', 'Opombe o izračunu ogljičnega odtisa'],
  hu: ['Biztonság és megfelelőség', 'A veszélyes anyagok környezeti és egészségügyi hatásai', 'Megjegyzések a szénlábnyom számításához'],
  ro: ['Siguranță și conformitate', 'Impactul substanțelor periculoase asupra mediului și sănătății', 'Note privind calcularea amprentei de carbon'],
  et: ['Ohutus ja vastavus', 'Ohtlike ainade keskkonna- ja tervisemõju', 'Märkused süsinikujälje arvutamise kohta'],
  lv: ['Drošība un atbilstība', 'Bīstamo vielu ietekme uz vidi un veselību', 'Piezīmes par oglekļa pēdas aprēķinu'],
  lt: ['Saugumas ir atitiktis', 'Pavojingų medžiagų poveikis aplinkai ir sveikatai', 'Pastabos dėl anglies pėdos skaičiavimo'],
  el: ['Ασφάλεια και συμμόρφωση', 'Περιβαλλοντικές και υγειονομικές επιπτώσεις των επικίνδυνων ουσιών', 'Σημειώσεις υπολογισμού του αποτυπώματος άνθρακα'],
  mt: ['Sikurezza u konformità', 'Impatti ambjentali u tas-saħħa tas-sustanzi perikolużi', 'Noti dwar il-kalkulu tal-impronta tal-karbonju'],
  ga: ['Sábháilteacht agus comhlíonadh', 'Tionchar na n-ábhar contúirteacha ar an gcomhshaol agus ar an tsláinte', 'Nótaí maidir le ríomh na lorg carbóin'],
};
const safetyComplianceDictionary = (language) => {
  const labels = safetyComplianceLabels[language];
  return labels ? { safetyCompliance: labels[0], environmentalImpact: labels[1], carbonFootprintNote: labels[2] } : {};
};

/** 「有害物质」板块标题（注明除镉铅汞外），其余语种回退英文。 */
const hazardousSubstancesLabels = {
  de: 'Gefährliche Stoffe (außer Cd, Pb, Hg)', fr: 'Substances dangereuses (sauf Cd, Pb, Hg)', es: 'Sustancias peligrosas (excepto Cd, Pb, Hg)',
  it: 'Sostanze pericolose (eccetto Cd, Pb, Hg)', nl: 'Gevaarlijke stoffen (behalve Cd, Pb, Hg)', pt: 'Substâncias perigosas (exceto Cd, Pb, Hg)',
  pl: 'Substancje niebezpieczne (z wyjątkiem Cd, Pb, Hg)', sv: 'Farliga ämnen (förutom Cd, Pb, Hg)', da: 'Farlige stoffer (undtagen Cd, Pb, Hg)',
  fi: 'Vaaralliset aineet (paitsi Cd, Pb, Hg)', no: 'Farlige stoffer (unntatt Cd, Pb, Hg)', hr: 'Opasne tvari (osim Cd, Pb, Hg)',
  bg: 'Опасни вещества (с изключение на Cd, Pb, Hg)', cs: 'Nebezpečné látky (kromě Cd, Pb, Hg)', sk: 'Nebezpečné látky (okrem Cd, Pb, Hg)',
  sl: 'Nevarne snovi (razen Cd, Pb, Hg)', hu: 'Veszélyes anyagok (Cd, Pb, Hg kivételével)', ro: 'Substanțe periculoase (cu excepția Cd, Pb, Hg)',
  et: 'Ohtlikud ained (v.a. Cd, Pb, Hg)', lv: 'Bīstamās vielas (izņemot Cd, Pb, Hg)', lt: 'Pavojingos medžiagos (išskyrus Cd, Pb, Hg)',
  el: 'Επικίνδυνες ουσίες (εκτός από Cd, Pb, Hg)', mt: 'Sustanzi perikolużi (ħlief Cd, Pb, Hg)', ga: 'Substaintí contúirteacha (seachas Cd, Pb, Hg)',
};

/** 「查看声明文件（DoC）」：公开页合规声明板块的入口按钮 */
const viewDocLabels = {
  zh: '查看声明文件（DoC）', en: 'View Declaration of Conformity (DoC)', de: 'Konformitätserklärung (DoC) ansehen',
  fr: 'Voir la déclaration de conformité (DoC)', es: 'Ver la declaración de conformidad (DoC)', it: 'Vedi la dichiarazione di conformità (DoC)',
  nl: 'Conformiteitsverklaring (DoC) bekijken', pt: 'Ver declaração de conformidade (DoC)', pl: 'Zobacz deklarację zgodności (DoC)',
  sv: 'Visa försäkran om överensstämmelse (DoC)', da: 'Se overensstemmelseserklæring (DoC)', fi: 'Näytä vaatimuksenmukaisuusvakuutus (DoC)',
  hr: 'Prikaži izjavu o sukladnosti (DoC)', bg: 'Преглед на декларацията за съответствие (DoC)', cs: 'Zobrazit prohlášení o shodě (DoC)',
  et: 'Vaata vastavusdeklaratsiooni (DoC)', el: 'Προβολή δήλωσης συμμόρφωσης (DoC)', hu: 'Megfelelőségi nyilatkozat (DoC) megtekintése',
  ga: 'Féach ar an bhfógra comhlíontachta (DoC)', lv: 'Skatīt atbilstības deklarāciju (DoC)', lt: 'Peržiūrėti atitikties deklaraciją (DoC)',
  mt: "Ara d-dikjarazzjoni ta' konformità (DoC)", ro: 'Vedeți declarația de conformitate (DoC)', sk: 'Zobraziť vyhlásenie o zhode (DoC)',
  sl: 'Ogled izjave o skladnosti (DoC)', no: 'Se samsvarserklæring (DoC)',
};

export function getTraceDictionary(language) {
  if (language === 'zh') return { ...zh, viewDoc: viewDocLabels.zh, contactPerson: contactPersonLabels.zh, postalCode: postalCodeLabels.zh };
  return {
    ...en,
    ...(core[language] || {}),
    ...(traceExtended[language] || {}),
    ...(viewDocLabels[language] ? { viewDoc: viewDocLabels[language] } : {}),
    ...safetyComplianceDictionary(language),
    ...(hazardousSubstancesLabels[language] ? { hazardousSubstances: hazardousSubstancesLabels[language] } : {}),
    contactPerson: contactPersonLabels[language] || contactPersonLabels.en,
    postalCode: postalCodeLabels[language] || postalCodeLabels.en,
    // 顶部推广条只做中文（主要面向中国市场推广）
    promoBarText: zh.promoBarText,
    promoBarAction: zh.promoBarAction,
    promoBarClose: zh.promoBarClose,
  };
}

/** 有害物质板块标题：企业关闭「（除镉铅汞外）」说明时，去掉标题末尾的括号注释，其余语言同理。 */
export function hazardousSubstancesTitle(t, showExclusionNote) {
  const full = t.hazardousSubstances || '';
  return showExclusionNote === false ? full.replace(/\s*[（(][^）)]*[）)]\s*$/, '') : full;
}
