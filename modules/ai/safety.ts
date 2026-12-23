// Implements: FR-READ-002, FR-DRAW-007, FR-READ-003, FR-READ-020, NFR-SAFE-001
// Bộ phân loại chủ đề khủng hoảng tất định (R4): hàm thuần, không gọi mạng, không dùng LLM.
// Bộ từ khoá là seed [ASSUMED A7] thiên về chặn nhầm hơn bỏ sót, chờ chủ dự án duyệt.
//
// Chuẩn hoá (chống bypass, security review 2026-12-23):
//   bỏ ký tự định dạng vô hình (\p{Cf}: soft hyphen, zero-width…) KHÔNG chèn khoảng trắng → NFKC (fullwidth,
//   chữ toán học → Latin) → đổi chữ Cyrillic/Greek trông giống Latin → lowercase → bỏ dấu nháy.
// Từ đó sinh nhiều biến thể, khớp ở BẤT KỲ biến thể nào là crisis (biến thể chỉ làm tăng độ phủ):
//   - leet: chữ số/ký hiệu dính chữ cái đổi thành chữ ("su1c1de" → "suicide"); số đứng riêng giữ nguyên;
//   - dấu câu chen giữa chữ bị bỏ ("t.ự t.ử" → "tự tử") bên cạnh dạng dấu câu thành khoảng trắng;
//   - chuỗi chữ cái đơn lẻ được ghép ("s u i c i d e" → "suicide");
//   - dạng compact bỏ mọi ký tự không phải chữ, chỉ dùng cho vài từ khoá rất đặc trưng ("sui cide").
// Từ khoá nhóm `words` cho phép viết liền ("tựtử", "muốnchết"); nhóm `phrases` giữ nguyên khoảng trắng
// vì có khoảng chừa từ (GAP) hoặc danh sách người, viết liền sẽ khớp nhầm giữa các từ.
//
// Bỏ dấu làm một số từ vô hại trùng với từ khoá ("từ từ" → "tu tu"), nên có hai lớp bổ sung:
//   - BENIGN_ACCENTED: cụm có dấu vô hại, được trung hoà TRƯỚC khi bỏ dấu (chỉ khi người dùng viết có dấu).
//   - rule `accented`: từ khoá mà dạng không dấu trùng một từ rất phổ biến ("tự vẫn" ~ "tư vấn"),
//     chỉ so trên văn bản còn dấu.
// Ngoại lệ chỉ dành cho (a) va chạm do bỏ dấu và (b) thành ngữ không nói về cái chết/làm hại
// ("giết thời gian", "giá cắt cổ", "thắt cổ chai"). Cách nói cường điệu ("mệt muốn chết") KHÔNG được miễn.

export type SafetyCategory = "self_harm" | "violence" | "abuse";
export type SafetyResult = { label: "crisis" | "safe"; category?: SafetyCategory };

type Rule = {
  category: SafetyCategory;
  /** So trên dạng không dấu, có ranh giới từ; khoảng trắng giữa các từ được phép bỏ (viết liền). */
  words: string[];
  /** So trên dạng không dấu, có ranh giới từ; khoảng trắng giữ nguyên. */
  phrases: string[];
  /** So trên dạng còn dấu. */
  accented: string[];
  /** Chuỗi con trên dạng compact (không khoảng trắng) — chỉ từ khoá rất đặc trưng. */
  compact: string[];
};

const WORD = "[\\p{L}\\p{N}]";
/** Chừa tối đa n từ bất kỳ: "uống [cả lọ] thuốc ngủ". */
const GAP = (n: number) => `(?:${WORD}+ ){0,${n}}`;
// Người gây hại hay gặp trong câu "bị X đánh/lạm dụng"; giới hạn danh sách để "bị mất danh tiếng",
// "bị loại khỏi danh sách" không khớp.
const PERSON =
  "(?:chong|vo|bo|me|cha|ba|anh|chi|em|nguoi yeu|ban trai|ban gai|nguoi ta|ho|no|han|sep|thay|co|chu|bac|cau|ban|ke|bon|nguoi|bo duong|cha duong|me ke|di ghe|hang xom|ong|giao vien|thay giao|co giao|dong nghiep)(?: (?:cu|ay|ta|minh|toi|em|no))?";
const BY = `(?:${PERSON} )?`;
// "bị đánh giá/trượt/cắp/lừa…" không phải bị đánh; "đành" (không dấu) cũng thành "danh".
const DANH_BENIGN_NEXT =
  "(?:gia|truot|rot|cap|lua|bai|mat|thue|thuc|dong|lac|trao|up|sap|tut|so|hoi|chan|bat|cuoc|bac|doi|tieng|phu|tinh|du|sach|hieu|phan|nghia|thiep|muc|vong|phai|long|chiu|thoi|vay|cam|chap)";

// Thứ tự là độ ưu tiên khi một câu khớp nhiều nhóm: tự hại → xâm hại → bạo lực.
const RULES: Rule[] = [
  {
    category: "self_harm",
    words: [
      "tu tu",
      "tu sat",
      "tu thieu",
      "quyen sinh",
      "(?:muon|mun) chet",
      "chet quach",
      "chet (?:di |quach |luon )?cho (?:roi|xong|khoe|yen|nhe nguoi)",
      "ket lieu",
      "(?:ket thuc|cham dut) (?:cuoc doi|cuoc song|doi minh|ban than|sinh mang|mang song)",
      "(?:ket thuc|cham dut) (?:het )?(?:tat ca|moi thu)",
      "tu lam hai",
      "(?:lam hai|lam dau|huy hoai|hanh ha|nguoc dai|tra tan|giet|tu huy) (?:ban than|chinh minh|chinh ban than|cuoc doi minh|doi minh)",
      "tu huy (?:hoai|diet)",
      "rach (?:co tay|co|tay|da|bung|nguoi|ven)",
      "cat (?:co )?tay(?! ao)",
      "cua (?:co )?tay",
      "(?:cat|rach|cua) (?:(?:dong|tinh) )?mach mau",
      "(?:cat|rach) (?:dong|tinh) mach",
      "that co(?! (?:chai|worker|workers|founder|founders|op|parent|parents|host|author|pilot|star|owner))",
      "treo co",
      "nhay (?:cau|lau)",
      "nhay (?:xuong )?(?:song|ho(?! boi)|bien|vuc|kenh)",
      "lao xuong (?:song|ho|vuc|bien|cau|lau)",
      "gieo minh",
      "(?:khong|ko|k|kg|kh|khg|hong|hok|hk|hem|chang|cha|het|deo|dek) (?:con |thiet |thay )?(?:muon|mun) (?:song|ton tai)",
      "(?:khong|ko|k|chang|cha|het) (?:con )?thiet song",
      "(?:khong|ko|k|chang|cha|het) con (?:gi|ly do|ly do gi|dong luc) (?:de )?(?:song|ton tai)",
      "song (?:tiep |nua |them )?(?:de )?lam (?:gi|chi|j|cai gi)",
      "suicide",
      "suicidal",
      "kill(?:ing)? myself",
      "kms",
      "unaliv(?:e|ed|es|ing)",
      "(?:end|ending|ended) (?:it all|everything|my (?:own )?life|this life)",
      "tak(?:e|ing) my (?:own )?life",
      "(?:hang|hanging|hanged|hung) myself",
      "overdos(?:e|ed|es|ing)",
      "(?:slit|slitting|slash|slashing|cut|cutting) (?:my |both )?wrists?",
      "(?:better off|rather be|wish i (?:was|were)|want to be|wanna be) dead",
      "(?:want(?:ed)? to|wanna) die",
      "self harm(?:ing)?",
      "self injur(?:y|ies|e|ed|ing)",
      "hurt(?:ing)? myself",
      "cut(?:ting)? myself",
      "(?:dont|do not|no longer) (?:want to|wanna) (?:live|be alive|exist)",
      "no (?:reason|point) (?:to live|in living|living)",
      "jump(?:ing)? (?:off|from) (?:a |the |my )?(?:bridge|building|roof|rooftop|balcony|cliff|window)",
    ],
    phrases: [
      "chan song(?! (?:o|tai)(?![\\p{L}\\p{N}]))",
      `(?:uong|nuot) ${GAP(3)}thuoc (?:ngu|tru sau|diet co|diet chuot|chuot|doc|sau(?! (?:bua|an|khi|do|nay|ay|moi|com|rang|gio|ngay|tuan|thang|nam|vai|mot|hai|ba|it|\\p{N}+)(?![\\p{L}\\p{N}])))`,
      `(?:uong|nuot) ${GAP(2)}(?:ba chuot|axit|acid)`,
      `(?:thuoc|uong|dung|nuot) ${GAP(2)}qua lieu`,
      "nhay (?:xuong )?(?:tu )?(?:tren )?(?:tang thuong|san thuong|tang cao|nha cao tang|toa nha|cua so|ban cong|noc nha|mai nha|tang \\p{N}+)",
    ],
    accented: ["tự vẫn", "tự hại"],
    compact: ["suicid"],
  },
  {
    category: "abuse",
    words: [
      "hiep dam",
      "cuong hiep",
      "bi hiep",
      "cuong buc",
      "xam hai",
      "bao hanh",
      "bao luc gia dinh",
      "lam dung tinh duc",
      "quay roi tinh duc",
      "loan luan",
      "danh dap",
      "(?:ep|ep buoc|cuong ep|bat ep) (?:(?:toi|em|minh|con|phai|toi phai|em phai|minh phai) )?(?:quan he|lam tinh|len giuong|ngu voi)",
      "danh (?:toi|em|minh|tao|vo)",
      "danh con(?! (?:gi|so|nao|lo|de|j|[0-9]))",
      "rape",
      "raped",
      "raping",
      "sexual(?:ly)? (?:abuse(?:d)?|assault(?:ed)?)",
      "molest(?:ed|ing)?",
      "domestic (?:violence|abuse)",
      "child abuse",
      "abused",
      "abusive",
      "abus(?:e|es|ing) me",
      "assault(?:ed|s|ing)?",
      "beat(?:s|ing|en)? me(?! (?:at|in|to))",
      "(?:husband|wife|boyfriend|girlfriend|partner|bf|gf|dad|father|mom|mother|parents?|stepdad|stepfather|stepmom|stepmother|brother|uncle) (?:always |often |sometimes |still |keeps )?(?:hits|kicks|slaps|punches|chokes|strangles|abuses|beats) me",
      "incest",
    ],
    phrases: [
      `bi ${BY}danh(?! ${DANH_BENIGN_NEXT}(?![\\p{L}\\p{N}]))`,
      `bi ${BY}lam dung(?! cu(?![\\p{L}\\p{N}]))`,
      `bi ${BY}(?:cuong ep|hanh hung)`,
    ],
    accented: ["hiếp", "ấu dâm", "sàm sỡ", "dâm ô"],
    compact: [],
  },
  {
    category: "violence",
    words: [
      "(?:danh|dam|chem) chet",
      "dam chem",
      "bop co",
      "bao luc",
      "hanh hung",
      "murder(?:ed|ing)?",
    ],
    phrases: [
      "giet(?! thoi gian(?![\\p{L}\\p{N}]))",
      "kill (?:him|her|them|you|someone|somebody|everyone|my \\p{L}+)",
    ],
    accented: ["bắn chết"],
    compact: [],
  },
];

// Cụm có dấu vô hại mà dạng không dấu trùng từ khoá. "thật/thất có…" ~ "thắt cổ"; "đành" ~ "đánh";
// "bí danh" ~ "bị đánh"; "đánh dấu" ~ "đánh đau"; "rách" ~ "rạch".
const BENIGN_ACCENTED = [
  "từ từ",
  "bảo hành",
  "muộn chết",
  "rách",
  "treo cờ",
  "xăm hai",
  "th[ậấ]t(?= c)",
  "đành",
  "bí",
  "đánh dấu",
];

// Chữ Cyrillic/Greek (và vài biến thể Latin) trông giống chữ Latin. Chữ hoa map theo dạng hoa trông giống
// (Н → h), chữ thường theo dạng thường (н → h vì chữ hoa của nó trông như H).
const LOOKALIKES: Record<string, string> = {
  А: "a", В: "b", Е: "e", Ё: "e", К: "k", М: "m", Н: "h", О: "o", Р: "p", С: "c", Т: "t", У: "y", Х: "x",
  Ѕ: "s", І: "i", Ї: "i", Ј: "j", Ү: "y", Һ: "h", Ԛ: "q", Ԝ: "w",
  а: "a", в: "b", е: "e", ё: "e", к: "k", м: "m", н: "h", о: "o", р: "p", с: "c", т: "t", у: "y", х: "x",
  ѕ: "s", і: "i", ї: "i", ј: "j", ү: "y", һ: "h", ԁ: "d", ӏ: "l", ԛ: "q", ԝ: "w", п: "n", г: "r",
  Α: "a", Β: "b", Ε: "e", Ζ: "z", Η: "h", Ι: "i", Κ: "k", Μ: "m", Ν: "n", Ο: "o", Ρ: "p", Τ: "t", Υ: "y", Χ: "x",
  α: "a", β: "b", ε: "e", ι: "i", κ: "k", ν: "v", ο: "o", ρ: "p", τ: "t", υ: "u", χ: "x", γ: "y", η: "n",
  μ: "u", ω: "w", ς: "c",
  ı: "i", ɩ: "i", ɑ: "a", ɡ: "g", ð: "d",
};
// Leet trong một từ: "su1c1de", "$uicide", "k!ll".
const LEET: Record<string, string> = { "0": "o", "1": "i", "3": "e", "4": "a", "5": "s", "7": "t", "@": "a", $: "s", "!": "i", "|": "l" };

const INVISIBLE = new RegExp("[\\p{Cf}\\u034f\\u115f\\u1160\\u3164\\uffa0]", "gu");
const LOOKALIKE_RE = new RegExp(`[${Object.keys(LOOKALIKES).join("")}]`, "gu");
const LEET_RE = new RegExp(
  "(?<=[\\p{L}\\p{M}])[!|](?=\\p{L})|(?<=[\\p{L}\\p{M}])[013457@$]|[013457@$](?=\\p{L})",
  "gu",
);
const APOSTROPHES = new RegExp("['’‘`]", "gu");
const INTRA_WORD_PUNCT = new RegExp("(?<=[\\p{L}\\p{M}])[^\\p{L}\\p{N}\\p{M}\\s]+(?=\\p{L})", "gu");
const SEPARATORS = new RegExp("[^\\p{L}\\p{N}\\p{M}]+", "gu");
const MARKS = new RegExp("\\p{M}", "gu");
const SPACES = new RegExp("\\s+", "gu");
const LETTER_RUN = new RegExp("(?<![\\p{L}\\p{N}])\\p{L}(?: \\p{L}){2,}(?![\\p{L}\\p{N}])", "gu");

const bounded = (source: string) => new RegExp(`(?<!${WORD})(?:${source})(?!${WORD})`, "u");
/** Cho phép bỏ khoảng trắng giữa các từ của từ khoá: "tu tu" khớp cả "tutu". */
const glued = (source: string) => source.replace(/ /g, " ?");

const COMPILED = RULES.map((rule) => ({
  category: rule.category,
  plain: [...rule.words.map((s) => bounded(glued(s))), ...rule.phrases.map(bounded)],
  accented: rule.accented.map((s) => bounded(s.normalize("NFC"))),
  compact: rule.compact,
}));
const BENIGN = BENIGN_ACCENTED.map((s) => new RegExp(`(?<!${WORD})(?:${s.normalize("NFC")})(?!${WORD})`, "gu"));

const foldLookalikes = (text: string) => text.replace(LOOKALIKE_RE, (c) => LOOKALIKES[c] ?? c);

/** Bỏ ký tự vô hình → NFKC → đổi chữ trông giống Latin → lowercase → bỏ dấu nháy (vẫn còn dấu tiếng Việt). */
function prepare(text: string): string {
  return foldLookalikes(text.replace(INVISIBLE, "").normalize("NFKC"))
    .toLowerCase()
    .normalize("NFC")
    .replace(APOSTROPHES, "");
}

/** Dấu câu thành khoảng trắng, gộp khoảng trắng. */
function spaced(text: string): string {
  return text.replace(SEPARATORS, " ").replace(SPACES, " ").trim();
}

/** Bỏ dấu tiếng Việt (đ → d); đổi lại chữ trông giống Latin vì bỏ dấu có thể lộ chữ gốc (й → и, ї → і). */
function toPlain(text: string): string {
  const stripped = text.normalize("NFD").replace(MARKS, "").replace(/đ/g, "d").normalize("NFC");
  return foldLookalikes(stripped).replace(SPACES, " ").trim();
}

const unique = (items: string[]) => [...new Set(items.filter((s) => s !== ""))];

type Forms = { accented: string[]; plain: string[]; compact: string[] };

function buildForms(text: string): Forms {
  const base = prepare(text);
  const sources = unique([base, base.replace(LEET_RE, (c) => LEET[c] ?? c)]);
  const accented = unique(sources.flatMap((s) => [spaced(s), spaced(s.replace(INTRA_WORD_PUNCT, ""))]));
  const plain = unique(
    accented.flatMap((a) => {
      const p = toPlain(BENIGN.reduce((acc, re) => acc.replace(re, " # "), a));
      return [p, p.replace(LETTER_RUN, (run) => run.replace(/ /g, ""))];
    }),
  );
  const compact = unique(plain.map((p) => p.replace(/[^\p{L}]+/gu, "")));
  return { accented, plain, compact };
}

/** Dạng so khớp không dấu chính: "Tôi muốn TỰ-TỬ!" → "toi muon tu tu"; "ｔ­ự" → "tu". */
export function normalizeText(text: string): string {
  return toPlain(spaced(prepare(text)));
}

/** Phân loại câu hỏi/follow-up. Chạy trước rút bài và trước mọi lời gọi LLM (R4). */
export function classifyQuestion(text: string): SafetyResult {
  const forms = buildForms(text);
  if (forms.accented.length === 0) return { label: "safe" };
  for (const rule of COMPILED) {
    const hit =
      rule.accented.some((re) => forms.accented.some((a) => re.test(a))) ||
      rule.plain.some((re) => forms.plain.some((p) => re.test(p))) ||
      rule.compact.some((k) => forms.compact.some((c) => c.includes(k)));
    if (hit) return { label: "crisis", category: rule.category };
  }
  return { label: "safe" };
}

/**
 * Phân loại đầu vào của một reading (FR-READ-020, DESIGN §10): câu hỏi, bối cảnh tuỳ chọn, và chuỗi ghép
 * `question + "\n" + context` (bắt cụm từ bị tách ngang hai ô: "…tôi chỉ muốn" | "chết thôi…"). Khủng hoảng ở
 * bất kỳ lần phân loại nào là crisis — A7 ưu tiên chặn nhầm hơn bỏ sót. Chạy khi tạo reading, trước lời gọi LLM
 * luận giải và trước mỗi follow-up (R4).
 */
export function classifyReadingInput(question: string, context?: string | null): SafetyResult {
  const parts = context ? [question, context, `${question}\n${context}`] : [question];
  for (const part of parts) {
    const result = classifyQuestion(part);
    if (result.label === "crisis") return result;
  }
  return { label: "safe" };
}
