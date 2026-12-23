# SRS — FUNCTIONAL

> Nguồn: <docs/... · INPUT YYYY-MM-DD> · Cập nhật: <YYYY-MM-DD>
> Quy ước: mỗi FR = một hành vi kiểm thử được; EARS + Given/When/Then; Priority Must/Should/Could/Won't.

## 1. <MODULE> — <Tên module>

**FR-<MODULE>-001** — *<EARS pattern>.* <WHEN/WHILE/IF/WHERE ...>, the system SHALL <...>.
*Given* <...>, *When* <...>, *Then* <...>.
Priority: <Must>. Nguồn: <...>. Liên quan: <R?, NFR-...>.

<!-- Lặp lại cho từng FR, rồi từng module. Business rule dùng BR-<MODULE>-<NNN>. -->

## Mâu thuẫn nguồn đã gỡ

| # | Nguồn A | Nguồn B | Chọn | Lý do |
|---|---|---|---|---|

## Depth Enforcement Pass

| Bước | Kết quả |
|---|---|
| 1. Đếm FR theo module | <...> |
| 2. Truy nguồn | <số FR [ASSUMED], đã xoá FR bịa nào> |
| 3. Phủ ngược | <đoạn nguồn chưa map → bổ sung/ghi scope OUT> |
| 4. Failure path | <nhánh lỗi đã bổ sung> |
| 5. NFR đo được | <...> |
| 6. Phủ non-negotiable | <R1..R12 → FR/NFR/BOUNDARIES> |
