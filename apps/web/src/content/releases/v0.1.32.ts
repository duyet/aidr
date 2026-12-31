import type { Release } from "../../lib/releases/types";

export const release: Release = {
  version: "0.1.32",
  date: "2026-12-31",
  from: "2026-12-14",
  to: "2026-12-31",
  compare: { base: "web-v0.1.23", head: "web-v0.1.32" },
  title: {
    en: "Model pages, papers with slides, and a new home page",
    vi: "Trang model, bài báo có slide và trang chủ mới",
  },
  intro: {
    en: "Every new AI model now has its own page, with prices, context and benchmark scores, and you can compare up to four side by side. Every paper opens with a diagram, and the Paper of the day comes with slides. The home page is now the day's brief.",
    vi: "Mỗi model AI mới giờ có trang riêng, với giá, độ dài ngữ cảnh và điểm benchmark, và bạn có thể đặt tối đa bốn model cạnh nhau để so sánh. Mỗi bài báo mở đầu bằng một hình vẽ, còn Bài báo của ngày có thêm slide. Trang chủ giờ là bản tin ngắn của ngày.",
  },
  stats: [
    {
      value: "106",
      label: { en: "new features", vi: "tính năng mới" },
    },
    {
      value: "162",
      label: { en: "fixes", vi: "bản sửa lỗi" },
    },
    {
      value: "15",
      label: { en: "speed-ups", vi: "cải thiện tốc độ" },
    },
    {
      value: "3",
      label: {
        en: "summary lengths to pick from",
        vi: "độ dài tóm tắt để chọn",
      },
    },
  ],
  cover: {
    src: "/releases/v0.1.32/paper-of-the-day.webp",
    width: 1040,
    height: 240,
    alt: {
      en: "The Paper of the day on aidr.today for Thursday, Dec 31, 2026: a bar chart of how well each method follows instructions, with YiMu v1 highest at 78.98, next to the paper's title.",
      vi: "Bài báo của ngày trên aidr.today, thứ Năm 31/12/2026: biểu đồ cột cho thấy mỗi phương pháp làm theo chỉ dẫn tốt đến đâu, YiMu v1 cao nhất với 78,98 điểm, bên cạnh tên bài báo.",
    },
  },
  highlights: [
    {
      label: {
        en: "A page for every new model",
        vi: "Mỗi model mới có một trang",
      },
      text: {
        en: "Models lists new releases by day. Filters narrow it by lab, open weights, context and size. A model page has its price per million tokens, context, benchmark scores with their source and date, and a link to the lab's own announcement.",
        vi: "Trang Models liệt kê các model mới theo ngày. Bộ lọc thu hẹp danh sách theo hãng, model mở trọng số, độ dài ngữ cảnh và kích thước. Trang của mỗi model có giá trên một triệu token, độ dài ngữ cảnh, điểm benchmark kèm nguồn và ngày đo, cùng liên kết tới thông báo của chính hãng.",
      },
      image: {
        src: "/releases/v0.1.32/models.webp",
        width: 1040,
        height: 686,
        alt: {
          en: "The Model releases list on aidr.today, grouped by day, with leaderboard pills such as GPQA Diamond and ARC-AGI-2 above it and a Compare box on some rows.",
          vi: "Danh sách model mới trên aidr.today, xếp theo ngày, phía trên có các nút bảng xếp hạng như GPQA Diamond và ARC-AGI-2, một số dòng có ô So sánh.",
        },
      },
      href: "/models",
    },
    {
      label: {
        en: "Compare models side by side",
        vi: "So sánh các model cạnh nhau",
      },
      text: {
        en: "Tick Compare on up to four models to see their scores in one table, with the best one marked. Each benchmark has a page that ranks every model on it, with a chart of score against cost.",
        vi: "Đánh dấu So sánh ở tối đa bốn model để xem điểm của chúng trong một bảng, model tốt nhất được đánh dấu. Mỗi benchmark có một trang xếp hạng mọi model, kèm biểu đồ điểm số so với chi phí.",
      },
      image: {
        src: "/releases/v0.1.32/model-page.webp",
        width: 1040,
        height: 840,
        alt: {
          en: "The Claude Opus 5.6 page on aidr.today: the lab, release date and Flagship tag, a short description, pictures from the announcement, links to OpenRouter and AnyRouter, Add to compare, and a box with release date, kind, context, price and task.",
          vi: "Trang Claude Opus 5.6 trên aidr.today: tên hãng, ngày ra mắt và nhãn Flagship, đoạn mô tả ngắn, ảnh từ thông báo, liên kết tới OpenRouter và AnyRouter, nút Thêm vào so sánh, và ô ghi ngày ra mắt, loại, độ dài ngữ cảnh, giá và tác vụ.",
        },
      },
      href: "/models",
    },
    {
      label: {
        en: "Papers start with a picture",
        vi: "Bài báo mở đầu bằng hình vẽ",
      },
      text: {
        en: "Every paper on Papers opens with a diagram, and many show a chart of their main result, drawn from numbers quoted in the paper. Each paper has its own page. The Paper of the day also has slides and flash cards.",
        vi: "Mỗi bài trên trang Papers mở đầu bằng một hình vẽ, và nhiều bài có biểu đồ kết quả chính, vẽ từ các con số trích trong bài. Mỗi bài báo có trang riêng. Bài báo của ngày còn có slide và thẻ ghi nhớ.",
      },
      image: {
        src: "/releases/v0.1.32/paper-of-the-day.webp",
        width: 1040,
        height: 240,
        alt: {
          en: "The Paper of the day for Dec 31, 2026: a bar chart where YiMu v1 scores 78.98 against five other methods, beside the title YiMu: Direct Your Avatar in Real Time with Versatile Control.",
          vi: "Bài báo của ngày 31/12/2026: biểu đồ cột với YiMu v1 đạt 78,98 điểm so với năm phương pháp khác, bên cạnh tên bài YiMu: Direct Your Avatar in Real Time with Versatile Control.",
        },
      },
      href: "/papers",
    },
    {
      label: {
        en: "The home page is the day's brief",
        vi: "Trang chủ là bản tin ngắn của ngày",
      },
      text: {
        en: "Home opens with the date, one lead story and numbered rows, and shows each story once. The count under the brief is every story of the day, the same number Calendar shows. Topics open from one button.",
        vi: "Trang chủ mở đầu bằng ngày, một tin chính và các dòng đánh số, mỗi tin chỉ hiện một lần. Con số dưới bản tin là tổng số tin trong ngày, đúng như trang Lịch. Chủ đề mở từ một nút.",
      },
      image: {
        src: "/releases/v0.1.32/home-brief.webp",
        width: 1040,
        height: 686,
        alt: {
          en: "The aidr.today home page for Thursday, Dec 31: a lead story with a picture, seven numbered stories in two columns, Show more, and a count of 36 stories.",
          vi: "Trang chủ aidr.today ngày thứ Năm 31/12: một tin chính có ảnh, bảy tin đánh số xếp hai cột, nút Xem thêm và tổng số 36 tin.",
        },
      },
      href: "/",
    },
    {
      label: {
        en: "Pick your summary length",
        vi: "Chọn độ dài tóm tắt",
      },
      text: {
        en: "Under Aa, Summary length has Very short, Short and Medium. Under each summary, Useful? takes a thumbs up or down, and Report a problem tells us what is wrong with the story.",
        vi: "Trong mục Aa, Độ dài tóm tắt có Rất ngắn, Ngắn và Vừa. Dưới mỗi tóm tắt, mục Hữu ích? cho bạn bấm thích hoặc không thích, còn Báo lỗi giúp bạn cho chúng tôi biết tin đó sai ở đâu.",
      },
      image: {
        src: "/releases/v0.1.32/story-useful.webp",
        width: 1040,
        height: 738,
        alt: {
          en: "A story page on aidr.today with its headline and one-sentence summary, then Useful? with thumbs up and down and a Report a problem link, then Read original, Copy AI;DR, Share, the sources and the tags with small logos.",
          vi: "Một trang tin trên aidr.today với tiêu đề và tóm tắt một câu, bên dưới là mục Hữu ích? có nút thích và không thích cùng liên kết Báo lỗi, rồi tới các nút đọc bài gốc, sao chép, chia sẻ, các nguồn và các thẻ có logo nhỏ.",
        },
      },
    },
    {
      label: {
        en: "Weeks leads with the latest issue",
        vi: "Trang Tuần mở đầu bằng số mới nhất",
      },
      text: {
        en: "Weeks shows the newest weekly issue first, with its picture and top three stories, then a sign-up for the Monday email, then past issues as rows.",
        vi: "Trang Tuần hiện số bản tin tuần mới nhất trước, kèm ảnh và ba tin đầu, tiếp theo là ô đăng ký nhận email thứ Hai, rồi tới các số cũ xếp thành dòng.",
      },
      image: {
        src: "/releases/v0.1.32/weeks.webp",
        width: 1040,
        height: 372,
        alt: {
          en: "The AI;DR Weekly page: issue 13 for Dec 21 to 27, 2026 with its picture and three numbered stories, a Read all 10 stories button, and a Get it every Monday sign-up.",
          vi: "Trang AI;DR Tuần Này: số 13 cho tuần 21 đến 27/12/2026, có ảnh và ba tin đánh số, nút Đọc cả 10 tin, và ô đăng ký Nhận vào mỗi thứ Hai.",
        },
      },
      href: "/weeks",
    },
    {
      label: {
        en: "Easier to read for AI agents",
        vi: "Dễ đọc hơn cho AI agent",
      },
      text: {
        en: "Every page has a Markdown copy at the same address plus .md. llms.txt starts with the key facts and one call to try, and a missing page suggests the one you probably meant.",
        vi: "Mỗi trang có một bản Markdown ở cùng địa chỉ, thêm đuôi .md. llms.txt mở đầu bằng các thông tin chính và một lệnh gọi để thử, còn trang không tồn tại sẽ gợi ý trang bạn có thể đang tìm.",
      },
      href: "/llms.txt",
    },
  ],
  changes: [
    {
      kind: "feature",
      scope: "web",
      text: {
        en: "Each model has its own page with price, context, task, the lab's announcement and its pictures. Models lists releases first, by day.",
        vi: "Mỗi model có trang riêng với giá, độ dài ngữ cảnh, tác vụ, thông báo của hãng và ảnh kèm theo. Trang Models đưa danh sách model mới lên đầu, xếp theo ngày.",
      },
      commit: "e7fc075d",
    },
    {
      kind: "feature",
      scope: "web",
      text: {
        en: "Filter Models by lab, open weights, context and size.",
        vi: "Lọc trang Models theo hãng, model mở trọng số, độ dài ngữ cảnh và kích thước.",
      },
      commit: "a1876f70",
    },
    {
      kind: "feature",
      scope: "web",
      text: {
        en: "Benchmark scores from Epoch AI, Artificial Analysis and model cards, a page per benchmark with charts, and a compare view for up to four models.",
        vi: "Điểm benchmark từ Epoch AI, Artificial Analysis và thẻ model, mỗi benchmark có một trang kèm biểu đồ, và trang so sánh tối đa bốn model.",
      },
      commit: "98cd415e",
    },
    {
      kind: "feature",
      scope: "web",
      text: {
        en: "Each model links to its official release post.",
        vi: "Mỗi model có liên kết tới bài thông báo chính thức.",
      },
      commit: "724f4152",
    },
    {
      kind: "feature",
      scope: "web",
      text: {
        en: "Each paper opens on its own page. The Paper of the day links to its day, with the explainer, slides, facts and sources.",
        vi: "Mỗi bài báo mở ở trang riêng. Bài báo của ngày dẫn tới trang của ngày đó, có phần giải thích, slide, thông tin chính và nguồn.",
      },
      commit: "31b15f6c",
    },
    {
      kind: "feature",
      scope: "web",
      text: {
        en: "Every paper on Papers opens with its diagram, and every paper card has a picture.",
        vi: "Mỗi bài trên trang Papers mở đầu bằng hình vẽ, và mọi thẻ bài báo đều có ảnh.",
      },
      commit: "165c6be2",
    },
    {
      kind: "feature",
      scope: "web",
      text: {
        en: "Papers get a chart of their main result, drawn from numbers quoted in the paper.",
        vi: "Bài báo có biểu đồ kết quả chính, vẽ từ các con số trích trong bài.",
      },
      commit: "6ae74fbc",
    },
    {
      kind: "feature",
      scope: "web",
      text: {
        en: "The brief is the home page, and the day page has its arrows beside the date, Brief and All stories views, and a Share panel.",
        vi: "Bản tin ngắn trở thành trang chủ, còn trang ngày có mũi tên ngay cạnh ngày, hai chế độ Bản tin và Tất cả tin, cùng bảng Chia sẻ.",
      },
      commit: "abede02c",
    },
    {
      kind: "feature",
      scope: "web",
      text: {
        en: "Weeks leads with the latest issue, its picture and top three stories.",
        vi: "Trang Tuần mở đầu bằng số mới nhất, kèm ảnh và ba tin đầu.",
      },
      commit: "5c342067",
    },
    {
      kind: "feature",
      scope: "web",
      text: {
        en: "Pick Very short, Short or Medium summaries under Aa.",
        vi: "Chọn tóm tắt Rất ngắn, Ngắn hoặc Vừa trong mục Aa.",
      },
      commit: "beb50293",
    },
    {
      kind: "feature",
      scope: "web",
      text: {
        en: "Useful? under each summary, a Report a problem sheet on the story page, and a Feedback link in the footer.",
        vi: "Mục Hữu ích? dưới mỗi tóm tắt, bảng Báo lỗi trên trang tin, và liên kết Góp ý ở chân trang.",
      },
      commit: "c58889c9",
    },
    {
      kind: "feature",
      scope: "web",
      text: {
        en: "Tags that name a lab, company, model or product show its logo.",
        vi: "Thẻ nhắc tới một hãng, công ty, model hay sản phẩm hiện logo của nó.",
      },
      commit: "8a653a88",
    },
    {
      kind: "feature",
      scope: "web",
      text: {
        en: "Earlier days need a free account in every layout, as the card grid already did. Today stays open to everyone.",
        vi: "Các ngày trước cần tài khoản miễn phí ở mọi kiểu hiển thị, như lưới thẻ trước đó. Hôm nay vẫn mở cho mọi người.",
      },
      commit: "cd58d741",
    },
    {
      kind: "feature",
      scope: "web",
      text: {
        en: "Markdown copies of every page, key facts in llms.txt, common questions on the home page, and 404 pages that suggest where to go.",
        vi: "Bản Markdown cho mọi trang, thông tin chính trong llms.txt, câu hỏi thường gặp trên trang chủ, và trang 404 gợi ý nơi nên tới.",
      },
      commit: "5ad2b89a",
      pr: 1640,
    },
    {
      kind: "feature",
      scope: "web",
      text: {
        en: "The home page has its own title and description in each language.",
        vi: "Trang chủ có tiêu đề và mô tả riêng cho từng ngôn ngữ.",
      },
      commit: "8b4ca096",
      pr: 1631,
    },
    {
      kind: "fix",
      scope: "web",
      text: {
        en: "Home shows the day's real story count, the same number as Calendar.",
        vi: "Trang chủ hiện đúng số tin trong ngày, giống trang Lịch.",
      },
      commit: "a86d97da",
    },
    {
      kind: "fix",
      scope: "web",
      text: {
        en: "Calendar, day and week lists load small stored pictures. The Weeks page used to pull about 8 MB of pictures on a phone.",
        vi: "Lịch, trang ngày và trang tuần tải ảnh nhỏ đã lưu sẵn. Trước đây trang Tuần tải khoảng 8 MB ảnh trên điện thoại.",
      },
      commit: "1537eb5b",
    },
    {
      kind: "fix",
      scope: "web",
      text: {
        en: "The story thumbnail sits on the title row, and source chips stay on one row.",
        vi: "Ảnh nhỏ của tin nằm cùng hàng với tiêu đề, và các nguồn nằm gọn trên một hàng.",
      },
      commit: "f34a47b1",
    },
    {
      kind: "fix",
      scope: "web",
      text: {
        en: "The article's site and its Hacker News thread show as separate sources.",
        vi: "Trang của bài viết và thảo luận trên Hacker News hiện thành hai nguồn riêng.",
      },
      commit: "8c089662",
    },
    {
      kind: "fix",
      scope: "web",
      text: {
        en: "A story with a title but no readable page still gets a summary.",
        vi: "Tin có tiêu đề nhưng không đọc được nội dung trang vẫn có tóm tắt.",
      },
      commit: "b977db46",
    },
    {
      kind: "fix",
      scope: "web",
      text: {
        en: "Stories from Vietnamese sources show their stored English translation.",
        vi: "Tin từ nguồn tiếng Việt hiện bản dịch tiếng Anh đã lưu.",
      },
      commit: "0bdd0426",
    },
    {
      kind: "fix",
      scope: "web",
      text: {
        en: "The privacy page has its own address in each language.",
        vi: "Trang quyền riêng tư có địa chỉ riêng cho từng ngôn ngữ.",
      },
      commit: "3fbd03bc",
    },
  ],
};
