import type { Release } from "../../lib/releases/types";

export const release: Release = {
  version: "0.1.19",
  date: "2026-11-25",
  from: "2026-10-23",
  to: "2026-11-25",
  compare: { base: "web-v0.1.18", head: "web-v0.1.19" },
  title: {
    en: "A new look for aidr.today",
    vi: "aidr.today có giao diện mới",
  },
  intro: {
    en: "Every page has a new design. Text is set in Inter, the site opens in a light theme with dark one tap away, and story pages lead with the AI;DR summary. AI;DR Weekly now reads like a newspaper, the current week shows live as it fills, and one button copies a story or a whole day for a social post.",
    vi: "Mọi trang đều có thiết kế mới. Chữ dùng font Inter, trang mặc định mở ở chế độ sáng và chỉ cần một lần bấm để chuyển sang tối, còn trang tin đặt phần tóm tắt AI;DR lên đầu. AI;DR Tuần Này giờ trình bày như một tờ báo, tuần hiện tại cập nhật trực tiếp khi có tin mới, và một nút bấm chép một tin hay cả ngày để đăng mạng xã hội.",
  },
  stats: [
    { value: "78", label: { en: "changes", vi: "thay đổi" } },
    { value: "25", label: { en: "features", vi: "tính năng" } },
    { value: "17", label: { en: "fixes", vi: "bản sửa lỗi" } },
    { value: "9", label: { en: "speed-ups", vi: "cải thiện tốc độ" } },
  ],
  cover: {
    src: "/releases/v0.1.19/cover.webp",
    width: 1440,
    height: 900,
    alt: {
      en: "The aidr.today homepage for Friday, Dec 4, 2026, in the new design: topic chips, the AI;DR card with eight numbered stories in two columns, then the lead story and the trending list.",
      vi: "Trang chủ aidr.today ngày thứ Sáu 4/12/2026 với thiết kế mới: các nút chủ đề, thẻ AI;DR gồm tám tin đánh số chia hai cột, rồi tới tin chính và danh sách trending.",
    },
  },
  highlights: [
    {
      label: { en: "A new design", vi: "Thiết kế mới" },
      text: {
        en: "Headlines and text use Inter, the colors are new in both light and dark, and the header keeps Today, Weeks, Calendar and search in one row. The site opens in the light theme, and Aa switches it.",
        vi: "Tiêu đề và nội dung dùng font Inter, bảng màu mới cho cả chế độ sáng và tối, còn thanh trên cùng gom Hôm nay, Tuần, Lịch và ô tìm kiếm vào một hàng. Trang mặc định mở ở chế độ sáng, đổi được trong Aa.",
      },
      href: "/",
    },
    {
      label: {
        en: "Story pages lead with AI;DR",
        vi: "Trang tin đặt AI;DR lên đầu",
      },
      text: {
        en: "A story page puts the AI;DR summary right under the headline, with the source, the picture and what to read next beside it. On the homepage a click on a ranked story opens it in a side drawer, so you keep your place.",
        vi: "Trang tin đặt phần tóm tắt AI;DR ngay dưới tiêu đề, bên cạnh là trang nguồn, ảnh và các tin nên đọc tiếp. Ở trang chủ, bấm vào một tin xếp hạng sẽ mở tin trong khung bên cạnh, nên bạn không bị mất chỗ đang đọc.",
      },
      image: {
        src: "/releases/v0.1.19/story.webp",
        width: 1440,
        height: 900,
        alt: {
          en: "A story page on Dec 4, 2026: the headline about the NSA asking OpenAI and Anthropic to pause cryptography research, the AI;DR summary under it, and the picture and Read next list on the right.",
          vi: "Một trang tin ngày 4/12/2026: tiêu đề về việc NSA yêu cầu OpenAI và Anthropic tạm dừng nghiên cứu mật mã, phần tóm tắt AI;DR bên dưới, ảnh và danh sách Đọc tiếp ở bên phải.",
        },
      },
      href: "/",
    },
    {
      label: {
        en: "AI;DR Weekly as a newspaper",
        vi: "AI;DR Tuần Này như một tờ báo",
      },
      text: {
        en: "The weekly issue is laid out like a newspaper, with a serif face and columns. /weeks now shows the calendar, with a week column next to the days, and the current week marked In progress, ranked live from the days so far.",
        vi: "Số báo tuần được trình bày như một tờ báo, dùng font có chân và chia cột. Trang /weeks giờ có lịch, kèm cột tuần cạnh các ngày, và tuần hiện tại được gắn nhãn Đang diễn ra, xếp hạng trực tiếp từ những ngày đã có.",
      },
      image: {
        src: "/releases/v0.1.19/weeks.webp",
        width: 1440,
        height: 900,
        alt: {
          en: "The /weeks page on Dec 4, 2026: the AI;DR Weekly masthead for issue 9, the weekly email signup, the December calendar with a week column, and the latest edition on the right.",
          vi: "Trang /weeks ngày 4/12/2026: tiêu đề AI;DR Weekly số 9, ô đăng ký email hằng tuần, lịch tháng 12 có cột tuần, và số mới nhất ở bên phải.",
        },
      },
      href: "/weeks",
    },
    {
      label: { en: "Copy for social", vi: "Chép để đăng mạng xã hội" },
      text: {
        en: "A button on story and day pages copies the headline and link, or every story of the day, ready to paste into a post.",
        vi: "Một nút trên trang tin và trang ngày chép tiêu đề kèm link, hoặc toàn bộ tin trong ngày, để dán thẳng vào bài đăng.",
      },
      href: "/calendar",
    },
    {
      label: { en: "More ways to show AI;DR", vi: "Thêm cách hiển thị AI;DR" },
      text: {
        en: "The AI;DR card opens as text and has two more views, 2 rows and 3 rows. Press ? on the homepage to see the keyboard shortcuts.",
        vi: "Thẻ AI;DR mặc định hiện dạng chữ và có thêm hai kiểu xem 2 hàng và 3 hàng. Bấm ? ở trang chủ để xem các phím tắt.",
      },
      href: "/",
    },
    {
      label: { en: "Vietnamese in one font", vi: "Tiếng Việt chỉ một font" },
      text: {
        en: "Some readers saw a Vietnamese word drawn in two fonts, plain letters in one and accented letters in another. Each font now ships as one file, so every letter of a word matches.",
        vi: "Một số bạn đọc thấy chữ tiếng Việt bị lẫn hai font, chữ thường một kiểu còn chữ có dấu một kiểu khác. Giờ mỗi font chỉ còn một tệp, nên mọi chữ cái trong một từ đều cùng kiểu.",
      },
      href: "/?lang=vi",
    },
  ],
  changes: [
    {
      kind: "feature",
      scope: "web",
      text: {
        en: "New design across the site: Inter, new light and dark colors, a new header, and restyled home, story, day, calendar, weekly, release and footer pages.",
        vi: "Thiết kế mới cho toàn trang: font Inter, màu sáng và tối mới, thanh trên cùng mới, cùng giao diện mới cho trang chủ, trang tin, trang ngày, lịch, số tuần, trang phát hành và chân trang.",
      },
      commit: "e340d14",
      pr: 1111,
    },
    {
      kind: "feature",
      scope: "web",
      text: {
        en: "Story pages lead with the AI;DR summary.",
        vi: "Trang tin đặt phần tóm tắt AI;DR lên đầu.",
      },
      commit: "84aed51",
      pr: 1114,
    },
    {
      kind: "feature",
      scope: "web",
      text: {
        en: "Ranked rows open the story in a side drawer, and the site opens in the light theme.",
        vi: "Bấm vào dòng tin xếp hạng sẽ mở tin trong khung bên cạnh, và trang mặc định mở ở chế độ sáng.",
      },
      commit: "1d34cf2",
    },
    {
      kind: "feature",
      scope: "web",
      text: {
        en: "AI;DR Weekly is laid out as a newspaper, and the Vietnamese issue is called AI;DR Tuần Này.",
        vi: "AI;DR Weekly được trình bày như một tờ báo, và số tiếng Việt có tên AI;DR Tuần Này.",
      },
      commit: "00a653d",
      pr: 1115,
    },
    {
      kind: "feature",
      scope: "web",
      text: {
        en: "/weeks shows the edition calendar with a week column next to the days.",
        vi: "Trang /weeks có lịch các số báo, kèm cột tuần cạnh các ngày.",
      },
      commit: "e0ea611",
      pr: 1132,
    },
    {
      kind: "feature",
      scope: "web",
      text: {
        en: "The current week shows as a live edition marked In progress until Sunday night.",
        vi: "Tuần hiện tại hiện như một số báo trực tiếp, gắn nhãn Đang diễn ra cho đến tối Chủ nhật.",
      },
      commit: "15875d0",
      pr: 1136,
    },
    {
      kind: "feature",
      scope: "web",
      text: {
        en: "Copy a story or a whole day as headline and link for a social post.",
        vi: "Chép một tin hoặc cả ngày dưới dạng tiêu đề kèm link để đăng mạng xã hội.",
      },
      commit: "82ef02e",
      pr: 1104,
    },
    {
      kind: "feature",
      scope: "web",
      text: {
        en: "The AI;DR card opens as text and adds 2 rows and 3 rows views.",
        vi: "Thẻ AI;DR mặc định hiện dạng chữ và có thêm kiểu xem 2 hàng và 3 hàng.",
      },
      commit: "3a3e92d",
    },
    {
      kind: "feature",
      scope: "web",
      text: {
        en: "Press ? on the homepage for the keyboard shortcuts.",
        vi: "Bấm ? ở trang chủ để xem phím tắt.",
      },
      commit: "541675f",
    },
    {
      kind: "feature",
      scope: "web",
      text: {
        en: "Vote buttons are 44 px tall on touch screens, easier to tap.",
        vi: "Nút bình chọn cao 44 px trên màn hình cảm ứng, dễ bấm hơn.",
      },
      commit: "ad05cc7",
    },
    {
      kind: "feature",
      scope: "web",
      text: {
        en: "aidr.today/c opens the Chrome extension in the Chrome Web Store.",
        vi: "aidr.today/c mở tiện ích Chrome trên Chrome Web Store.",
      },
      commit: "f775ec3",
    },
    {
      kind: "feature",
      scope: "extension",
      text: {
        en: "The new tab follows the redesigned site.",
        vi: "Tab mới theo thiết kế mới của trang web.",
      },
      commit: "a8e5b2b",
    },
    {
      kind: "fix",
      scope: "web",
      text: {
        en: "Vietnamese words no longer mix two fonts.",
        vi: "Chữ tiếng Việt không còn bị lẫn hai font.",
      },
      commit: "4bdf9c5",
      pr: 1087,
    },
    {
      kind: "fix",
      scope: "web",
      text: {
        en: "A shared week page shows the lead story's card instead of a broken publisher picture.",
        vi: "Khi chia sẻ trang tuần, ảnh xem trước dùng thẻ của tin chính thay vì ảnh hỏng từ trang nguồn.",
      },
      commit: "2d11565",
      pr: 1134,
    },
    {
      kind: "fix",
      scope: "web",
      text: {
        en: "Week pages have a Back to all weeks link at the top and bottom.",
        vi: "Trang tuần có link Quay lại tất cả các tuần ở đầu và cuối trang.",
      },
      commit: "c15344f",
    },
    {
      kind: "perf",
      scope: "web",
      text: {
        en: "Story share cards are served as ready-made files from og.aidr.today and are a quarter of their old size, so link previews load faster.",
        vi: "Thẻ chia sẻ của tin được phục vụ sẵn từ og.aidr.today và chỉ còn một phần tư dung lượng cũ, nên ảnh xem trước của link tải nhanh hơn.",
      },
      commit: "51b2602",
      pr: 1093,
    },
    {
      kind: "perf",
      scope: "web",
      text: {
        en: "Day share cards are drawn during the news run, before anyone asks for them.",
        vi: "Ảnh chia sẻ của từng ngày được vẽ sẵn ngay trong lượt lấy tin, trước khi có ai cần đến.",
      },
      commit: "6bdb56e",
    },
  ],
};
