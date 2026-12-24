# INPUT — yêu cầu nhận qua hội thoại

Append-only. Mỗi lần chủ dự án đưa yêu cầu qua hội thoại, thêm một mục mới ở cuối file và dán
**nguyên văn** — không diễn giải, không sửa chính tả, không gộp với mục cũ. FR trích nguồn bằng
`INPUT <YYYY-MM-DD>`. Mục sau mâu thuẫn mục trước thì mục sau thắng.

## 2026-12-23 — chạy toàn tuyến phát triển, deploy, test theo tài liệu docs/, hỏi xác nhận tối thiểu

sử dụng skill phù hợp trong dự án để chạy phát triển deploy test toàn bộ sản phẩm theo tài liệu
docs/Lên kế hoạch website tarot.pdf
=> ưu tiên việc hỏi confirm ít nhất có thể

## 2026-12-23 — chọn model theo bước: Sol cho luận giải đầu, Luna cho follow-up

> Chuyển tiếp nguyên văn qua phiên hạ tầng `tarot-platform-1d` (cùng chủ dự án), sau benchmark 3 model
> trên Responses API. Biến môi trường do phiên hạ tầng đặt trên Vercel: `OPENAI_MODEL_READING=gpt-6.2-sol`,
> `OPENAI_MODEL_FOLLOWUP=gpt-6-luna`, `OPENAI_MODEL=gpt-6-luna` (fallback).

áp dụng đề xuất "dùng Sol cho lần luận giải đầu (lúc người dùng cảm nhận chất lượng rõ nhất) và Luna cho các câu follow-up. Việc này cần sửa code, nên để specs quyết định. Kết quả trên mới là 1 lần chạy cho mỗi tình huống, chỉ mang tính định hướng;" => đưa cho phiên bên cạnh thực hiện

## 2026-12-23 — web phải dùng tốt trên mobile; sửa spec sau khi pipeline MVP xong

> Ngữ cảnh: rà soát cho thấy FR-UI-002 đã có nhưng thiếu tiêu chí và test cho mobile. Phương án (b) =
> đợi pipeline `/autopilot` đang chạy xong rồi mới `/specify --revise` phần responsive.

kiểm tra sản phẩm đã có yêu cầu reponsive chưa, cần cho cả người dùng xem web trên mobile

chọn (b) và báo cáo tiến độ

## 2026-12-23 — duyệt bản dịch tiếng Việt 78 lá; ý nghĩa theo chủ đề do LLM soạn + LLM duyệt, dùng cho MVP

> Ngữ cảnh: trả lời hai điểm chờ quyết định. (1) Bản dịch nháp `data/tarot/i18n/vi.json` (T-007: thuật
> ngữ tên lá, 5 quy ước dịch, cách ghi nguồn theo ấn bản de Laurence 1918). (2) T-034 ý nghĩa theo chủ
> đề, 4 phương án: A giữ A6 · B chủ dự án tự viết · C AI soạn nháp offline bám văn bản Waite rồi duyệt
> từng đoạn · D mua license.

1. duyệt
2. chọn C, và cho phép LLM review duyệt luôn

ok làm ngay, và sử dụng cho cả MVP lẫn các bản về sau, sau này sẽ review và update lại sau

## 2026-12-23 — nghĩa chung hiện đại + mô tả hình (imagery) thay grounding Waite, gộp vào T-034

> Chuyển tiếp nguyên văn qua phiên `tarot-platform-b9` (cùng chủ dự án). Ngữ cảnh: Claude đánh giá việc
> gửi ảnh lá bài cho LLM. Đề xuất: không gửi ảnh mà gửi mô tả hình dạng text (`imagery_vi`), soạn offline,
> có version, chụp vào snapshot lúc rút, chỉ dùng cho lượt luận giải đầu. Đồng thời chỉ ra `meaning` hiện
> tại (Waite 1910) quá cổ, ví dụ The Fool xuôi = "folly, mania, extravagance, delirium". Phối hợp: chủ dự
> án chọn "Gộp vào T-034".

đánh giá việc bốc bài xong, khi trải bài nên đưa hình ảnh và câu hỏi cho llm luôn, hay đưa mô tả ảnh + kèm câu hỏi cho llm để tối ưu token

đồng ý đề xuất và cả giải pháp Ví dụ The Fool xuôi đang là "dại dột, cuồng loạn, mê sảng, để lộ bí mật", trong khi cách đọc phổ biến hiện nay là khởi đầu mới, tự do, dám bước đi. Grounding như thế thì thêm ảnh hay mô tả cũng không cứu được chất lượng luận giải. Nên sửa phần này trước => để llm sửa cho tôi luôn

> Xác nhận trong phiên làm T-034 (câu hỏi chọn hướng; topic soạn lại từ core, bỏ bản topic soạn từ Waite):

Gộp: core trước (Khuyến nghị)

## 2026-12-23 — bỏ thông báo dữ liệu dưới form đặt câu hỏi

bỏ đoạn này "Câu hỏi và kết quả được lưu trên máy chủ, gắn với trình duyệt này, và được gửi tới OpenAI để luận giải. Bạn có thể xoá bất cứ lúc nào. Chính sách quyền riêng tư"

## 2026-12-23 — màn chuẩn bị năng lượng luôn chuyển động, thêm hiệu ứng thạch anh, bỏ công tắc giảm chuyển động

màn chuẩn bị năng lượng, luôn để chuyển động và thêm hiệu ứng cho đá thạch anh, "bỏ dòng giảm chuyển động: tắt"

## 2026-12-23 — đồng ý uptime check /api/health hằng ngày (chống Supabase Free tự pause)

Supabase gói Free tự tạm dừng sau khoảng 7 ngày không có truy cập, nên cần một uptime check gọi /api/health mỗi ngày -> đồng ý

## 2026-12-23 — cách hiển thị lớp core: trang kết quả gọn, prompt diễn đạt lại, bản hiển thị cho /cards

> Chuyển tiếp nguyên văn qua phiên `tarot-platform-b9` (cùng chủ dự án). Ngữ cảnh: Claude (phiên b9) kiểm
> tra production và đánh giá lớp core. Production (main 014567f) chưa có core; trang /cards công khai vẫn
> hiện nghĩa Waite ("dại dột, cuồng loạn, mê sảng"). Lớp core dễ hiểu và đúng cho vai trò grounding, nhưng
> chưa hợp để hiển thị thẳng: 156/156 đoạn mở đầu "Lá này gợi ý"/"Ở chiều ngược", 128/156 đoạn gọi "người
> hỏi" (ngôi thứ ba), "năng lượng" 70 lần, trung bình 27 tiếng/câu, khoảng 357 ký tự/đoạn. Ba đề xuất:
> (1) trang kết quả chỉ hiện keywords hoặc thu gọn đoạn nghĩa (bấm mới mở), luận giải AI mới là phần nói
> chuyện với người dùng; (2) prompt interpretation-v2 thêm quy tắc "diễn đạt lại theo câu hỏi, không chép
> nguyên câu grounding; xưng 'bạn'"; (3) trang /cards thay nghĩa Waite bằng lớp mới, kèm một bản hiển thị
> riêng (xưng "bạn", mở đầu đa dạng, ngắn hơn), soạn và duyệt theo cùng quy trình.

chốt cả 3 đề xuất

> Xác nhận trong phiên làm T-034 (ba câu hỏi chọn phương án):

Đúng; (1)(2) vào T-034, (3) task riêng

Nâng lên 4500

Merge main, deploy luôn

## 2026-12-23 — rà task/GAP; góp ý người dùng thử; bỏ text nhắc AI và "hệ thống rút"; bỏ ghi chú bản dịch chờ duyệt

> Ngữ cảnh: sau khi T-034 lên production, Claude (phiên b9) chạy 3 reading thật trên production (chủ dự án
> cho phép) và đánh giá chất lượng. Nguyên văn yêu cầu tiếp theo của chủ dự án:

1. kiểm tra lại toàn bộ task đã hoàn thành chưa, còn GAP gì không
2. đã đưa cho người dùng thử ở lần deploy trước có comment sau 
- diễn giải ngắn quá
- trả lời chung chung
=> đưa phương án, giải pháp (có thể sử dụng llm model tối ưu diễn giải tốt nhất, về việc đặt câu hỏi, có nên gợi ý đặt câu hỏi cho đầy đủ ngữ cảnh không)
3. các text mô tả "AI chỉ giúp diễn giải" các nội dung tương tự này bỏ đi, "lá bài do hệ thống rút" cũng nên sửa thành việc lá bài ngẫu nhiên với năng lượng  (rà soát hết cả site, đây là các text fix cứng), nên tạo cảm giác huyền bí, có tính đúng đắn tham khảo cho người dùng
4. trong thư viện lá bài vẫn còn để bản dịch nháp - đang chờ duyệt -> bỏ thông tin này, xác nhận duyệt

> Phương án Claude (phiên b9) đề xuất cho mục 2 (góp ý "ngắn quá, chung chung"): (A) gợi ý đặt câu hỏi theo
> chủ đề + ô "Bối cảnh" tuỳ chọn + nhắc khi câu hỏi quá ngắn hoặc dạng có/không, không bắt buộc; (B) prompt
> interpretation-v3: mỗi lá đi từ ý nghĩa → áp vào tình huống → dấu hiệu nên để ý, thêm phần câu chuyện giữa
> các lá, bỏ các phần trùng ý, bắt buộc nhắc chi tiết từ câu hỏi/bối cảnh, nâng trần output, disclaimer cố
> định ở server; (C) bộ eval ~20 câu hỏi với lá cố định + LLM chấm theo rubric để chọn model/mức suy luận bằng
> số liệu; (D) nút 👍/👎 dưới luận giải, chỉ lưu điểm + prompt version. Kèm: T-037 merge main.

1. cho merge
2. làm đủ A B C D

> Câu hỏi của Claude (phiên b9) cho phương án C: cấp OPENAI_API_KEY cho lần chạy eval bằng cách nào (bạn tự
> chạy / đặt vào .env.local / nhờ phiên infra pull) và ai chấm điểm output (Claude chấm / model OpenAI chấm).

dùng key đã gửi trước đó

Claude chấm (Recommended)

> Sau eval (v2 3,97 → v3 4,94/5) và review, Claude (phiên b9) hỏi ba điểm: deploy epic T-038..T-042 lên
> production; trần chi phí khi trần output tăng 1200 → 2500 (giữ 2000 lời gọi/ngày + theo dõi / hạ 1000 / thêm
> trần USD/ngày); có thêm `context` vào hook guard-secrets-pii không.

Deploy ngay (Recommended)

Giữ 2000 + theo dõi (Recommended)

Không thêm (Recommended)

## 2026-12-23 — thêm trải bài chuyên sâu, tham khảo keepember.com/vi/tarot

tham khảo phần trả bài chuyên sâu (https://keepember.com/vi/tarot)
=> apply thêm tính năng cho site hiện tại

## 2026-12-23 — luận giải v3 dài, rườm rà khi đọc

> Ngữ cảnh: sau deploy interpretation-v3 (main a048cae), chủ dự án thử production. Claude (phiên b9) đo reading
> thật 3 lá: 790 từ (~4 phút đọc; v3 TB 807 từ, v2 TB 575 từ); phân tích từng lá 42%, "câu chuyện" 15% kể lại
> từng lá, cơ hội + thách thức 14% lặp ý phần lá. Đề xuất: prompt v4 gọn (cắt phần lặp, giữ độ cụ thể) + trang kết
> quả thu gọn (mở sẵn thông điệp chính, ý chính từng lá, lời khuyên); đo lại bằng eval với tiêu chí súc tích.

đã thử xem nhưng diễn giải hơi dài gây rườm rà khi đọc

Gọn prompt + thu gọn UI (Recommended)

~450 từ, đọc ~2 phút (Recommended)

> Sau eval lần 2 (v5 gọn 4,88/5 so với v3 4,04; súc tích 2,73 → 4,86; 3 lá 807 → 506 từ; đánh đổi độ sâu
> 5,00 → 4,59), Claude (phiên b9) hỏi có deploy prompt v5 + trang kết quả thu gọn không.

Deploy ngay (Recommended)
