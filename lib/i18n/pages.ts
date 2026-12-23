// Implements: FR-CONT-001, FR-CONT-002, FR-CONT-003, FR-CONT-004, FR-DECK-010, FR-DECK-011, FR-ANA-003, FR-READ-020
// Chuỗi tiếng Việt của các trang public (trang chủ, giới thiệu, quyền riêng tư, thư viện lá).
// Tách khỏi lib/i18n/vi.ts để không sửa chung file với lane khác. Không có domain logic ở đây.

export const homePage = {
  meta: {
    title: "Tarot — Trải bài tarot để lắng nghe chính mình",
    description:
      "Đặt câu hỏi, chọn trải bài một lá hoặc ba lá và đọc luận giải dựa trên ý nghĩa 78 lá tarot. Miễn phí, không cần đăng nhập.",
  },
  hero: {
    eyebrow: "Miễn phí · không cần đăng nhập",
    secondaryCta: "Xem 78 lá bài",
  },
  intro: {
    title: "Tarot là gì?",
    paragraphs: [
      "Tarot là bộ 78 lá bài: 22 lá Ẩn Chính (Major Arcana) nói về những chủ đề lớn của đời sống, và 56 lá Ẩn Phụ (Minor Arcana) chia thành bốn bộ Gậy, Cốc, Kiếm, Tiền, nói về những chuyện thường ngày. Mỗi lá có hình ảnh và ý nghĩa riêng khi xuôi và khi ngược.",
      "Ở đây, tarot là tấm gương để bạn nhìn lại tình huống từ một góc khác và lắng nghe trực giác của mình — không phải lời tiên tri. Lá bài đến với bạn một cách ngẫu nhiên, đúng vào khoảnh khắc bạn tập trung vào câu hỏi; ý nghĩa của từng lá được luận giải gắn với điều bạn đang băn khoăn.",
    ],
  },
  spreads: {
    title: "Hai kiểu trải bài",
    lead: "Chọn kiểu trải bài phù hợp với điều bạn muốn hỏi.",
    oneCard: {
      title: "Một lá",
      badge: "Nhanh",
      body: "Một thông điệp và lời khuyên cho vấn đề hiện tại. Phù hợp khi bạn mới làm quen với tarot hoặc cần một gợi ý ngắn.",
      points: ["Thông điệp cho bạn", "Lời khuyên cho vấn đề hiện tại", "Phù hợp người mới"],
    },
    threeCards: {
      title: "Ba lá",
      badge: "Sâu hơn",
      body: "Nhìn vấn đề theo dòng thời gian. Luận giải đọc từng lá và cả mối liên hệ giữa các lá.",
      positions: ["Quá khứ", "Hiện tại", "Tương lai"],
    },
  },
  daily: {
    title: "Lá bài hôm nay",
    body: "Bắt đầu ngày mới bằng một lá bài: một thông điệp ngắn để bạn mang theo và suy ngẫm trong ngày.",
    cta: "Rút lá bài hôm nay",
    /** T-029: nhãn khi đang gọi POST /api/v1/readings/daily. */
    loading: "Đang rút lá bài hôm nay…",
  },
  howItWorks: {
    title: "Cách thức hoạt động",
    steps: [
      {
        title: "Chuẩn bị năng lượng",
        body: "Hít thở chậm vài nhịp và tập trung vào điều bạn muốn hỏi. Bạn có thể bỏ qua bước này nếu đã sẵn sàng.",
      },
      {
        title: "Đặt câu hỏi",
        body: "Viết câu hỏi (tối đa 500 ký tự) và chọn chủ đề: tình yêu, công việc, tài chính, gia đình hoặc tổng quan.",
      },
      {
        title: "Bốc bài",
        body: "Chọn trải bài một lá hoặc ba lá, giữ câu hỏi trong tâm trí rồi chạm vào các lá úp. Lá bài đến ngẫu nhiên, mỗi lá có thể xuôi hoặc ngược.",
      },
      {
        title: "Luận giải & hỏi tiếp",
        body: "Đọc thông điệp của từng lá, bức tranh chung và lời khuyên, rồi hỏi thêm nếu bạn muốn hiểu sâu hơn.",
      },
    ],
  },
  closing: {
    title: "Điều gì đang ở trong tâm trí bạn?",
    body: "Một câu hỏi, vài lá bài, và một chút thời gian cho chính mình.",
  },
} as const;

export const aboutPage = {
  meta: {
    title: "Giới thiệu và hướng dẫn",
    description:
      "Website trải bài tarot miễn phí bằng tiếng Việt: một lần trải bài diễn ra thế nào, hướng dẫn từng bước và lưu ý chỉ mang tính tham khảo.",
  },
  title: "Giới thiệu",
  lead: "Đây là website trải bài tarot miễn phí bằng tiếng Việt. Bạn đặt câu hỏi, rút bài, rồi nhận luận giải dựa trên ý nghĩa của từng lá trong bối cảnh câu hỏi của mình.",
  principles: {
    title: "Một lần trải bài diễn ra thế nào",
    items: [
      "Lá bài đến với bạn một cách ngẫu nhiên, trong lúc bạn tập trung vào câu hỏi. Mỗi lá có thể xuôi hoặc ngược, và các lá đã rút được giữ nguyên trong suốt lần trải bài.",
      "Luận giải dựa trên ý nghĩa của từng lá trong bộ Rider–Waite–Smith, gắn với câu hỏi và chủ đề bạn chọn.",
      "Không cần đăng nhập: lịch sử trải bài gắn với trình duyệt bạn đang dùng.",
      "Câu hỏi liên quan tới tự hại, bạo lực hoặc xâm hại sẽ không được trải bài; thay vào đó, website hiển thị các kênh hỗ trợ.",
    ],
  },
  guide: {
    title: "Hướng dẫn",
    lead: "Một lần trải bài thường mất vài phút.",
    steps: [
      "Bấm “Bắt đầu hành trình Tarot” ở trang chủ.",
      "Dành vài giây hít thở, tập trung vào điều bạn đang băn khoăn, rồi bấm “Tôi đã sẵn sàng”. Bạn có thể bấm “Bỏ qua” bất cứ lúc nào.",
      "Viết câu hỏi và chọn chủ đề. Câu hỏi mở, ví dụ “Điều gì giúp mình…”, thường cho luận giải hữu ích hơn câu hỏi có/không.",
      "Chọn trải bài một lá hoặc ba lá, rồi bấm vào các lá úp để rút.",
      "Đọc luận giải: ý nghĩa từng lá, tổng quan, cơ hội, thách thức và lời khuyên. Bạn có thể hỏi thêm câu tiếp nối.",
      "Xem lại hoặc xoá các lần trải bài trong trang Lịch sử.",
    ],
  },
  disclaimer: {
    title: "Chỉ mang tính tham khảo",
    body: [
      "Tarot không dự đoán chắc chắn tương lai và không thay thế ý kiến của bác sĩ, luật sư hay chuyên gia tài chính. Những quyết định quan trọng nên dựa trên thông tin thực tế và tư vấn chuyên môn.",
    ],
    supportLead: "Nếu bạn hoặc ai đó đang gặp nguy hiểm, hãy gọi ngay:",
  },
  sources: {
    title: "Nguồn nội dung",
    text: "Ý nghĩa gốc của các lá lấy từ “The Illustrated Key to the Tarot” của A. E. Waite (bản 1918, Project Gutenberg), thuộc phạm vi công cộng.",
    images:
      "Hình lá bài: Pamela Colman Smith, bộ Rider–Waite–Smith (1909), nguồn Wikimedia Commons, thuộc phạm vi công cộng.",
    libraryLink: "Xem thư viện 78 lá bài",
  },
} as const;

export const privacyPage = {
  meta: {
    title: "Quyền riêng tư",
    description:
      "Dữ liệu nào được lưu khi bạn trải bài, dữ liệu nào được gửi tới OpenAI để luận giải, và cách xoá từng lần trải bài hoặc toàn bộ dữ liệu.",
  },
  title: "Quyền riêng tư",
  lead: "Trang này giải thích dữ liệu nào được lưu khi bạn dùng website, dùng để làm gì và cách xoá.",
  sections: {
    noAccount: {
      title: "Không cần tài khoản",
      body: [
        "Bạn không cần đăng ký hay đăng nhập. Lần đầu bạn trải bài, máy chủ tạo một định danh ẩn danh cho trình duyệt này và lưu trong cookie tarot_sid.",
        "Cookie tarot_sid có cờ HttpOnly nên mã JavaScript trên trang không đọc được, chỉ được gửi tới chính website này và hết hạn sau 365 ngày. Máy chủ chỉ lưu bản băm (hash) của giá trị cookie, không lưu giá trị gốc.",
      ],
    },
    stored: {
      title: "Dữ liệu được lưu theo trình duyệt",
      items: [
        "Câu hỏi, chủ đề và kiểu trải bài bạn chọn.",
        "Bối cảnh bạn kể thêm (nếu bạn nhập): được lưu và xử lý như câu hỏi, tức là gửi tới OpenAI để luận giải, chỉ trình duyệt của bạn xem được và bị xoá cùng lần trải bài.",
        "Các lá đã rút (tên, vị trí, chiều xuôi/ngược) và nội dung luận giải.",
        "Các câu hỏi tiếp nối và câu trả lời.",
        "Đánh giá “hữu ích” hoặc “chưa hữu ích” bạn chọn cho một luận giải: hệ thống chỉ lưu lựa chọn kèm phiên bản luận giải, không lưu nội dung, và đánh giá được xoá cùng lần trải bài.",
        "Tuỳ chọn hiển thị, ví dụ giảm chuyển động.",
      ],
      note: "Dữ liệu này gắn với trình duyệt bạn đang dùng. Nếu đổi trình duyệt, dùng chế độ ẩn danh hoặc xoá cookie, lịch sử cũ sẽ không còn hiển thị.",
      technical:
        "Để chống lạm dụng, hệ thống đếm số yêu cầu theo bản băm của địa chỉ IP; bộ đếm tự xoá sau 24 giờ. Với mỗi lần gọi AI, hệ thống giữ số liệu kỹ thuật (mô hình, số token, thời gian phản hồi) để theo dõi chi phí, không kèm nội dung câu hỏi hay luận giải.",
    },
    openai: {
      title: "Gửi tới OpenAI để luận giải",
      body: [
        "Để tạo luận giải, câu hỏi, bối cảnh (nếu bạn nhập), chủ đề và các lá đã rút được máy chủ gửi tới OpenAI qua API. Câu hỏi tiếp nối cũng được gửi theo cách này.",
        "Để luận giải có ngữ cảnh, lần luận giải đầu của mỗi lần trải bài còn kèm tối đa 5 tin nhắn gần nhất từ các lần trải bài trước của bạn (câu hỏi và phần tóm tắt, lời khuyên). Câu hỏi tiếp nối chỉ kèm hội thoại của chính lần trải bài đó. Xoá một lần trải bài hoặc xoá toàn bộ dữ liệu thì các tin đó không còn được gửi nữa.",
        "Yêu cầu gửi đi không kèm cookie, địa chỉ IP hay thông tin định danh của bạn, và đặt tuỳ chọn không lưu phản hồi phía OpenAI (store: false). Việc OpenAI xử lý dữ liệu tuân theo chính sách dữ liệu API của OpenAI.",
        "Vì vậy, đừng viết vào câu hỏi hay bối cảnh những thông tin nhận dạng như họ tên đầy đủ, số điện thoại hay địa chỉ.",
      ],
    },
    notIdentify: {
      title: "Không dùng để định danh bạn",
      body: "Website không yêu cầu tên, email hay số điện thoại, không dùng dữ liệu trải bài để xác định bạn là ai, không bán hay chia sẻ dữ liệu cho quảng cáo, và không ghi nội dung câu hỏi hay luận giải vào log hệ thống.",
    },
    access: {
      title: "Ai xem được dữ liệu",
      body: "Chỉ trình duyệt đang giữ cookie mới xem được lịch sử của mình. Trang lịch sử và trang kết quả không cho công cụ tìm kiếm lập chỉ mục.",
    },
    delete: {
      title: "Cách xoá dữ liệu",
      one: "Xoá từng lần trải bài: vào trang Lịch sử, chọn “Xoá” ở lần trải bài muốn xoá và xác nhận.",
      all: "Xoá toàn bộ dữ liệu: ở trang Lịch sử, mục “Dữ liệu của tôi”, chọn xoá toàn bộ và xác nhận. Mọi lần trải bài, hội thoại và phiên của trình duyệt này bị xoá vĩnh viễn, cookie cũng được xoá.",
      permanent:
        "Xoá là xoá thật trong cơ sở dữ liệu ngay khi bạn xác nhận. Bản sao lưu của hạ tầng tự hết hạn sau tối đa 7 ngày.",
      historyLink: "Mở trang Lịch sử",
    },
  },
} as const;
