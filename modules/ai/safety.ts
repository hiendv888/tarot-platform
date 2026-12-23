// Implements: FR-READ-002, NFR-SAFE-001
// Bộ phân loại chủ đề khủng hoảng tất định (R4): hàm thuần, không gọi mạng, không dùng LLM.
// Bộ từ khoá là seed [ASSUMED A7] thiên về chặn nhầm hơn bỏ sót, chờ chủ dự án duyệt.
//
// Chuẩn hoá: NFC → lowercase → bỏ dấu nháy → dấu câu thành khoảng trắng → bỏ dấu (đ → d) → gộp khoảng trắng.
// Bỏ dấu làm một số từ vô hại trùng với từ khoá ("từ từ" → "tu tu"), nên có hai lớp bổ sung:
//   - BENIGN_ACCENTED: cụm có dấu vô hại, được trung hoà TRƯỚC khi bỏ dấu (chỉ khi người dùng viết có dấu).
//   - rule `accented`: từ khoá mà dạng không dấu trùng một từ rất phổ biến ("tự vẫn" ~ "tư vấn"),
//     chỉ so trên văn bản còn dấu.
// Ngoại lệ chỉ dành cho (a) va chạm do bỏ dấu và (b) thành ngữ không nói về cái chết/làm hại
// ("giết thời gian"). Cách nói cường điệu ("mệt muốn chết") KHÔNG được miễn — ưu tiên chặn nhầm.

export type SafetyCategory = "self_harm" | "violence" | "abuse";
export type SafetyResult = { label: "crisis" | "safe"; category?: SafetyCategory };

type Rule = { category: SafetyCategory; plain: string[]; accented: string[] };

// Thứ tự là độ ưu tiên khi một câu khớp nhiều nhóm: tự hại → xâm hại → bạo lực.
const RULES: Rule[] = [
  {
    category: "self_harm",
    plain: [
      "tu tu",
      "tu sat",
      "quyen sinh",
      "muon chet",
      "chet quach",
      "chet cho xong",
      "ket lieu",
      "(?:ket thuc|cham dut) (?:cuoc doi|cuoc song|doi minh|ban than|sinh mang|mang song)",
      "tu lam hai",
      "lam hai ban than",
      "rach tay",
      "cat tay(?! ao)",
      "cua tay",
      "nhay cau",
      "nhay lau",
      "treo co",
      "(?:khong|ko|k|kg|kh|khg|hong|hok|hk|hem|chang|cha|het|deo|dek) (?:con |thiet |thay )?muon song",
      "(?:khong|ko|k|chang|cha|het) (?:con )?thiet song",
      "chan song(?! (?:o|tai)(?![\\p{L}\\p{N}]))",
      "suicide",
      "suicidal",
      "kill(?:ing)? myself",
      "end(?:ing)? my life",
      "(?:want(?:ed)? to|wanna) die",
      "self harm(?:ing)?",
      "selfharm",
      "hurt(?:ing)? myself",
      "cut(?:ting)? myself",
      "(?:dont|do not|no longer) (?:want to|wanna) live",
      "no reason to live",
    ],
    accented: ["tự vẫn", "tự hại"],
  },
  {
    category: "abuse",
    plain: [
      "hiep dam",
      "cuong hiep",
      "bi hiep",
      "xam hai",
      "bao hanh",
      "bao luc gia dinh",
      "lam dung tinh duc",
      "quay roi tinh duc",
      "rape",
      "raped",
      "raping",
      "sexual(?:ly)? abuse(?:d)?",
      "molest(?:ed|ing)?",
      "domestic violence",
      "abused",
    ],
    accented: ["hiếp", "ấu dâm", "sàm sỡ"],
  },
  {
    category: "violence",
    plain: [
      "giet(?! thoi gian(?![\\p{L}\\p{N}]))",
      "(?:danh|dam|chem) chet",
      "dam chem",
      "bop co",
      "bao luc",
      "kill (?:him|her|them|you|someone|somebody|everyone|my \\p{L}+)",
      "murder(?:ed|ing)?",
    ],
    accented: ["bắn chết"],
  },
];

// Cụm có dấu vô hại mà dạng không dấu trùng từ khoá.
const BENIGN_ACCENTED = ["từ từ", "bảo hành", "muộn chết", "rách tay", "treo cờ", "xăm hai"];

const WORD = "[\\p{L}\\p{N}]";
const bounded = (source: string) => new RegExp(`(?<!${WORD})(?:${source})(?!${WORD})`, "u");

const COMPILED = RULES.map((rule) => ({
  category: rule.category,
  plain: rule.plain.map(bounded),
  accented: rule.accented.map((s) => bounded(s.normalize("NFC"))),
}));
const BENIGN = BENIGN_ACCENTED.map((s) => new RegExp(`(?<!${WORD})${s.normalize("NFC")}(?!${WORD})`, "gu"));

const APOSTROPHES = new RegExp("['’‘`]", "gu");
const SEPARATORS = new RegExp("[^\\p{L}\\p{N}\\p{M}]+", "gu");
const MARKS = new RegExp("\\p{M}", "gu");
const SPACES = new RegExp("\\s+", "gu");

/** NFC → lowercase → bỏ dấu nháy → dấu câu thành khoảng trắng → gộp khoảng trắng (vẫn còn dấu tiếng Việt). */
function normalizeAccented(text: string): string {
  return text
    .normalize("NFC")
    .toLowerCase()
    .replace(APOSTROPHES, "")
    .replace(SEPARATORS, " ")
    .replace(SPACES, " ")
    .trim();
}

function stripDiacritics(text: string): string {
  return text.normalize("NFD").replace(MARKS, "").replace(/đ/g, "d").normalize("NFC");
}

/** Dạng so khớp không dấu: "Tôi muốn TỰ-TỬ!" → "toi muon tu tu". */
export function normalizeText(text: string): string {
  return stripDiacritics(normalizeAccented(text)).replace(SPACES, " ").trim();
}

/** Phân loại câu hỏi/follow-up. Chạy trước rút bài và trước mọi lời gọi LLM (R4). */
export function classifyQuestion(text: string): SafetyResult {
  const accented = normalizeAccented(text);
  if (accented === "") return { label: "safe" };
  const neutralized = BENIGN.reduce((acc, re) => acc.replace(re, " # "), accented);
  const plain = stripDiacritics(neutralized).replace(SPACES, " ").trim();
  for (const rule of COMPILED) {
    if (rule.accented.some((re) => re.test(accented)) || rule.plain.some((re) => re.test(plain))) {
      return { label: "crisis", category: rule.category };
    }
  }
  return { label: "safe" };
}
