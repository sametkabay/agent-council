import type { Locale } from "@/i18n";

/**
 * The home screen's ambient demo is a hand-written script, not a council run (ui-ux-v2 §6.2). The
 * mock model's text ("Answer amber in round 1, seed …") looks bad on the home screen, and the
 * engine's queue speeds up under load, while this demo must stay slow and steady.
 *
 * Every scenario has four seats. An idea is 90–140 characters; its revision changes enough words
 * for the diff to be worth watching. `notes` holds one or two notes per round (rounds 1 and 2, in
 * that order), left by the neighbour who reads the card.
 */

export type NoteKind = "agree" | "partial" | "disagree";

export interface AmbientSeatScript {
  idea: Record<Locale, string>;
  /** Round 1 uses the first two, round 2 the next two. */
  notes: readonly NoteKind[];
  revision: Record<Locale, string>;
}

export interface AmbientScenario {
  id: string;
  question: Record<Locale, string>;
  seats: readonly AmbientSeatScript[];
}

/** Seat names are the demo's own, one set per language (K-0017 §8): Kehribar, Huş, Sedir, Kum. */
export const AMBIENT_SEAT_NAMES: Record<Locale, readonly string[]> = {
  en: ["Amber", "Birch", "Cedar", "Dune"],
  tr: ["Kehribar", "Huş", "Sedir", "Kum"],
};

export const AMBIENT_SCENARIOS: readonly AmbientScenario[] = [
  {
    id: "cafe-menu",
    question: {
      en: "Should a café shorten its morning menu?",
      tr: "Bir kafe sabah menüsünü kısaltmalı mı?",
    },
    seats: [
      {
        idea: {
          en: "Cut the menu to six items: prep gets faster and queues get shorter. Make up the lost sales with a weekly special.",
          tr: "Menüyü 6 ürüne indir; hazırlık süresi düşer, sıra kısalır. Kaybolan satışı haftalık özel ürünle telafi et.",
        },
        notes: ["partial", "agree", "agree", "agree"],
        revision: {
          en: "Cut the menu to eight items: prep gets faster and queues get shorter. Track the lost sales with data and keep the top two sellers.",
          tr: "Menüyü 8 ürüne indir; hazırlık süresi düşer, sıra kısalır. Kaybolan satışı veriyle izle ve en çok satan 2 ürünü koru.",
        },
      },
      {
        idea: {
          en: "Keep the full menu. Regulars come for the variety, and a smaller menu could send them to the café next door.",
          tr: "Menüyü olduğu gibi koru. Müdavimler çeşit için geliyor; küçük bir menü onları yan kafeye gönderebilir.",
        },
        notes: ["disagree", "partial", "partial", "agree"],
        revision: {
          en: "Keep most of the menu but drop the three slowest dishes. Regulars come for the variety, so test each cut for two weeks first.",
          tr: "Menünün çoğunu koru, en yavaş üç yemeği çıkar. Müdavimler çeşit için geliyor; her kesintiyi önce iki hafta dene.",
        },
      },
      {
        idea: {
          en: "Shorten it only at rush hour, from eight to ten. Everyone else still gets the full menu and keeps a favourite.",
          tr: "Menüyü yalnız yoğun saatte, sekiz ile on arasında kısalt. Diğer saatlerde tam menü sürsün, herkes favorisini bulsun.",
        },
        notes: ["agree", "agree", "partial", "agree"],
        revision: {
          en: "Shorten it only at rush hour, from eight to ten, and say so on a board by the door. The rest of the day the full menu stays.",
          tr: "Menüyü yalnız yoğun saatte, sekiz ile on arasında kısalt ve kapıdaki panoda duyur. Günün geri kalanında tam menü sürsün.",
        },
      },
      {
        idea: {
          en: "Ask the staff which dishes slow the line down. Remove those, not a fixed number, and watch what the queue does.",
          tr: "Ekibe hangi yemeklerin sırayı yavaşlattığını sor. Sabit bir sayı değil, onları çıkar ve sıranın ne yaptığına bak.",
        },
        notes: ["agree", "partial", "agree", "agree"],
        revision: {
          en: "Ask the staff and read the till data for the dishes that slow the line down. Remove those, not a fixed number, and review it monthly.",
          tr: "Ekibe sor ve sırayı yavaşlatan yemekler için kasa verisine bak. Sabit bir sayı değil, onları çıkar ve ayda bir gözden geçir.",
        },
      },
    ],
  },
  {
    id: "four-day-week",
    question: {
      en: "Should a small team try a four-day work week?",
      tr: "Küçük bir ekip dört günlük çalışma haftasını denemeli mi?",
    },
    seats: [
      {
        idea: {
          en: "Yes, as a six-week trial. Fewer days push the team to cut pointless meetings, and people come back rested.",
          tr: "Evet, altı haftalık bir deneme olarak. Daha az gün, anlamsız toplantıları kesmeye iter; insanlar dinlenmiş döner.",
        },
        notes: ["agree", "agree", "partial", "agree"],
        revision: {
          en: "Yes, as a six-week trial with a clear goal. Fewer days push the team to cut pointless meetings, and customers hear about the change first.",
          tr: "Evet, net bir hedefle altı haftalık deneme olarak. Daha az gün, anlamsız toplantıları kesmeye iter; müşteriler değişikliği önce duyar.",
        },
      },
      {
        idea: {
          en: "Not yet. Customers expect replies on Fridays, and the team is already stretched. Fix the workload first.",
          tr: "Henüz değil. Müşteriler cuma günü de yanıt bekliyor ve ekip zaten zorlanıyor. Önce iş yükünü düzelt.",
        },
        notes: ["partial", "partial", "disagree", "partial"],
        revision: {
          en: "Not yet. Customers expect Friday replies, so cover them with a rota. Fix the workload first, then run the trial.",
          tr: "Henüz değil. Müşteriler cuma yanıtı bekliyor; bunu nöbet düzeniyle karşıla. Önce iş yükünü düzelt, sonra denemeyi yap.",
        },
      },
      {
        idea: {
          en: "Try it with half the team. Compare output and mood against the other half before deciding for everyone.",
          tr: "Ekibin yarısıyla dene. Herkes için karar vermeden önce çıktıyı ve moral durumunu diğer yarıyla karşılaştır.",
        },
        notes: ["agree", "partial", "agree", "agree"],
        revision: {
          en: "Try it with half the team for a month. Compare output and mood against the other half, and ask the customers too.",
          tr: "Ekibin yarısıyla bir ay dene. Çıktıyı ve moral durumunu diğer yarıyla karşılaştır; müşterilere de sor.",
        },
      },
      {
        idea: {
          en: "Keep five days but make Fridays quiet: no meetings, no calls. It gives most of the focus without the risk.",
          tr: "Beş günü koru ama cumayı sakin yap: toplantı yok, arama yok. Riski almadan odağın çoğunu sağlar.",
        },
        notes: ["disagree", "agree", "partial", "agree"],
        revision: {
          en: "Keep five days but make Fridays quiet: no meetings, no calls, and protect that rule for a quarter before judging it.",
          tr: "Beş günü koru ama cumayı sakin yap: toplantı yok, arama yok. Karar vermeden önce bu kuralı bir çeyrek boyunca koru.",
        },
      },
    ],
  },
  {
    id: "rewrite-or-patch",
    question: {
      en: "Should we rewrite the old app or keep patching it?",
      tr: "Eski uygulamayı yeniden yazmalı mıyız, yamamaya devam mı?",
    },
    seats: [
      {
        idea: {
          en: "Keep patching. A rewrite freezes new features for months and usually repeats the old mistakes in new code.",
          tr: "Yamamaya devam et. Yeniden yazım aylarca yeni özelliği dondurur ve çoğu zaman eski hataları yeni kodda tekrarlar.",
        },
        notes: ["partial", "agree", "partial", "agree"],
        revision: {
          en: "Keep patching, but fence off the worst module and rebuild only that. A full rewrite freezes new features for months.",
          tr: "Yamamaya devam et, ama en kötü modülü ayır ve yalnız onu yeniden kur. Tam yeniden yazım aylarca yeni özelliği dondurur.",
        },
      },
      {
        idea: {
          en: "Rewrite it. Every fix takes twice as long as it should, and new hires cannot follow the code at all.",
          tr: "Yeniden yaz. Her düzeltme olması gerekenin iki katı sürüyor ve yeni gelenler kodu hiç takip edemiyor.",
        },
        notes: ["disagree", "partial", "disagree", "partial"],
        revision: {
          en: "Rewrite it in slices. Every fix takes twice as long as it should, so replace one screen at a time behind the old app.",
          tr: "Dilim dilim yeniden yaz. Her düzeltme olması gerekenin iki katı sürüyor; eski uygulamanın arkasında her seferinde bir ekranı değiştir.",
        },
      },
      {
        idea: {
          en: "Measure first. Count how many bugs and slow fixes come from the old code before spending months on either path.",
          tr: "Önce ölç. İki yola aylarını harcamadan önce hataların ve yavaş düzeltmelerin kaçının eski koddan geldiğini say.",
        },
        notes: ["agree", "agree", "agree", "partial"],
        revision: {
          en: "Measure first for two weeks. Count how many bugs and slow fixes come from the old code, then pick the cheaper path.",
          tr: "Önce iki hafta ölç. Hataların ve yavaş düzeltmelerin kaçının eski koddan geldiğini say, sonra daha ucuz yolu seç.",
        },
      },
      {
        idea: {
          en: "Add tests around the old app now. With tests in place, either a rewrite or a patch becomes much less scary.",
          tr: "Eski uygulamanın etrafına şimdi test ekle. Testler varken yeniden yazım da yama da çok daha az korkutucu olur.",
        },
        notes: ["agree", "partial", "agree", "agree"],
        revision: {
          en: "Add tests around the old app now, starting with the screens users touch most. Then a rewrite or a patch is far less scary.",
          tr: "Eski uygulamanın etrafına şimdi test ekle, en çok kullanılan ekranlardan başla. Sonra yeniden yazım da yama da çok daha az korkutucu.",
        },
      },
    ],
  },
  {
    id: "car-free-street",
    question: {
      en: "Should a city close its main street to cars at weekends?",
      tr: "Bir şehir ana caddesini hafta sonları arabalara kapatmalı mı?",
    },
    seats: [
      {
        idea: {
          en: "Yes. Walkers fill the street, shops sell more, and the air is cleaner. Start with Saturdays and measure the footfall.",
          tr: "Evet. Yayalar caddeyi doldurur, dükkânlar daha çok satar, hava temizlenir. Cumartesilerle başla ve yaya sayısını ölç.",
        },
        notes: ["agree", "partial", "agree", "agree"],
        revision: {
          en: "Yes. Walkers fill the street, shops sell more, and the air is cleaner. Start with Saturdays, measure the footfall and the shop sales.",
          tr: "Evet. Yayalar caddeyi doldurur, dükkânlar daha çok satar, hava temizlenir. Cumartesilerle başla; yaya sayısını ve dükkân satışlarını ölç.",
        },
      },
      {
        idea: {
          en: "No. Delivery vans and taxis still need the street, and the side roads will jam. Keep it open.",
          tr: "Hayır. Teslimat araçları ve taksiler caddeye hâlâ ihtiyaç duyuyor, yan yollar tıkanır. Caddeyi açık tut.",
        },
        notes: ["disagree", "partial", "partial", "disagree"],
        revision: {
          en: "Not all day. Delivery vans and taxis still need the street, so close it from noon to eight and let vans in before that.",
          tr: "Gün boyu değil. Teslimat araçları ve taksiler caddeye hâlâ ihtiyaç duyuyor; öğleden akşam sekize kadar kapat, öncesinde araçları al.",
        },
      },
      {
        idea: {
          en: "Run a three-month trial with a few planters and benches. People can judge a real street better than a plan.",
          tr: "Birkaç saksı ve bankla üç aylık bir deneme yap. İnsanlar gerçek bir caddeyi bir plandan daha iyi değerlendirir.",
        },
        notes: ["agree", "agree", "partial", "agree"],
        revision: {
          en: "Run a three-month trial with planters, benches and a survey. People can judge a real street better than a plan.",
          tr: "Saksı, bank ve bir anketle üç aylık deneme yap. İnsanlar gerçek bir caddeyi bir plandan daha iyi değerlendirir.",
        },
      },
      {
        idea: {
          en: "Ask the shop owners first. If most of them are against it, the street will not work, whatever the numbers say.",
          tr: "Önce dükkân sahiplerine sor. Çoğu karşıysa, sayılar ne derse desin, cadde işlemez; kimse sevmediği bir caddeyi korumaz.",
        },
        notes: ["partial", "agree", "partial", "agree"],
        revision: {
          en: "Ask the shop owners and the residents first. If most of them are against it, the street will not work, so listen before you plan.",
          tr: "Önce dükkân sahiplerine ve sakinlere sor. Çoğu karşıysa cadde işlemez; planlamadan önce dinle.",
        },
      },
    ],
  },
];

export type AmbientPhase = "thinking" | "writing" | "reading" | "noting" | "revising" | "round2" | "converging";

/** The one-line caption under the stage: it says in words what the scene is doing (not a log). */
export const AMBIENT_CAPTIONS: Record<Locale, Record<AmbientPhase, string>> = {
  en: {
    thinking: "Thinking",
    writing: "Writing ideas",
    reading: "Reading each other",
    noting: "Leaving notes",
    revising: "Revising",
    round2: "Round 2",
    converging: "Converging",
  },
  tr: {
    thinking: "Düşünüyor",
    writing: "Fikirlerini yazıyor",
    reading: "Birbirini okuyor",
    noting: "Not bırakıyor",
    revising: "Revize ediyor",
    round2: "2. tur",
    converging: "Uzlaşıyor",
  },
};
