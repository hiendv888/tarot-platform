# imagery-verify-v1 — đối chiếu `imagery` với ảnh lá bài thật

Ảnh chuẩn: `img/<slug>.png`, chuyển từ `public/tarot/cards/<slug>.webp` của repo. Đây chính là ảnh người
dùng thấy trên UI (Rider–Waite–Smith, Pamela Colman Smith 1909). Ảnh là nguồn sự thật duy nhất. Khi ảnh
khác lời Waite hay khác trí nhớ của bạn, ảnh đúng.

## Việc cần làm cho mỗi lá

1. Mở ảnh `img/<slug>.png` bằng Read tool và nhìn kỹ.
2. Đọc `imagery` của lá trong bản nháp. Tách thành từng chi tiết: nhân vật, tư thế, tay nào cầm gì, vật,
   con vật, màu, số lượng và cách xếp gậy/cốc/kiếm/đồng tiền, trái/phải, trên/dưới, bối cảnh, bầu trời.
3. Với từng chi tiết, so với ảnh:
   - **Sai** so với ảnh (màu sai, số lượng sai, đảo trái/phải, vật không có): `fail`.
   - **Không xác minh được** vì ảnh nhỏ hoặc mờ: không fail chỉ vì chi tiết này, nhưng khi viết lại thì bỏ.
   - "Trái/phải" luôn tính theo **góc nhìn người xem ảnh**.
4. `fail` thì viết lại `fixed`: giữ những chi tiết đúng, sửa chi tiết sai theo ảnh, bỏ chi tiết không chắc.
   Không thêm diễn giải ý nghĩa. `pass` thì `fixed` để chuỗi rỗng.

## Ràng buộc cho `fixed`

Theo `core-authoring.v1.md` mục `imagery`: 200–450 ký tự; chỉ tả; nhân vật tả trung tính ("một nhân vật",
"người trẻ", "nhân vật đội vương miện"); không tên lá, không tiếng Anh; không markdown hay ký tự `* # \` < >
[ ] _`; không dùng cụm nào trong danh sách cấm (có các từ chỉ giới như "đàn ông", "phụ nữ", "chàng trai",
"cô gái", "anh ấy", "cô ấy", "thiếu nữ").

## Đầu ra

Một JSON object, khoá là slug, đúng thứ tự file đầu vào:

```json
{
  "<slug>": {
    "verdict": "pass" | "fail",
    "wrong": ["chi tiết sai: bản nháp ghi ..., ảnh là ..."],
    "fixed": ""
  }
}
```

Sau khi viết file, kiểm `fixed` bằng:
`python3 check_imagery.py <file đầu ra> <file đầu vào>` cho tới khi `0 error(s)`.
