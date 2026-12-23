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

## 2026-12-23 — bỏ thông báo dữ liệu dưới form đặt câu hỏi

bỏ đoạn này "Câu hỏi và kết quả được lưu trên máy chủ, gắn với trình duyệt này, và được gửi tới OpenAI để luận giải. Bạn có thể xoá bất cứ lúc nào. Chính sách quyền riêng tư"

## 2026-12-23 — màn chuẩn bị năng lượng luôn chuyển động, thêm hiệu ứng thạch anh, bỏ công tắc giảm chuyển động

màn chuẩn bị năng lượng, luôn để chuyển động và thêm hiệu ứng cho đá thạch anh, "bỏ dòng giảm chuyển động: tắt"

## 2026-12-23 — đồng ý uptime check /api/health hằng ngày (chống Supabase Free tự pause)

Supabase gói Free tự tạm dừng sau khoảng 7 ngày không có truy cập, nên cần một uptime check gọi /api/health mỗi ngày -> đồng ý
