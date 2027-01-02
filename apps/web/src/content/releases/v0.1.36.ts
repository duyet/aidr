import type { Release } from "../../lib/releases/types";

export const release: Release = {
  version: "0.1.36",
  date: "2027-01-02",
  from: "2026-12-31",
  to: "2027-01-02",
  compare: { base: "web-v0.1.32", head: "web-v0.1.36" },
  title: {
    en: "A home page with short headlines and key numbers",
    vi: "Trang chủ có tiêu đề ngắn và số liệu chính",
  },
  intro: {
    en: "Each story on the home page now has its own short headline, a summary of one or two sentences and the numbers that matter. Click a story and the rest opens right there. After the first three stories, the order follows the topics you pick and what you read.",
    vi: "Mỗi tin trên trang chủ giờ có tiêu đề ngắn riêng, tóm tắt một hai câu và những con số đáng chú ý. Bấm vào tin, phần còn lại mở ra ngay tại chỗ. Sau ba tin đầu, thứ tự tin theo chủ đề bạn chọn và những gì bạn đọc.",
  },
  stats: [
    {
      value: "4",
      label: {
        en: "key numbers per story, at most",
        vi: "số liệu chính mỗi tin, nhiều nhất",
      },
    },
    {
      value: "3",
      label: {
        en: "looks: Photos, Text, Titles",
        vi: "kiểu xem: Ảnh, Chữ, Tiêu đề",
      },
    },
    {
      value: "2",
      label: {
        en: "languages, written together",
        vi: "ngôn ngữ, viết cùng lúc",
      },
    },
  ],
  cover: {
    src: "/releases/v0.1.36/cover.webp",
    width: 1560,
    height: 844,
    alt: {
      en: "The aidr.today home page for Saturday, Jan 2, 2027, with the first story open: the headline code-vad achieves SOTA accuracy with only 18 KiB of C code, a summary, a box with four numbers (17.9 KiB, 1,532, 857, 0.00125), more text, the original headline and the sources.",
      vi: "Trang chủ aidr.today ngày thứ Bảy 2/1/2027, bản tiếng Anh, tin đầu đang mở: tiêu đề về code-vad chỉ với 18 KiB mã C, đoạn tóm tắt, ô bốn con số (17,9 KiB, 1.532, 857, 0,00125), phần viết thêm, tiêu đề gốc và các nguồn.",
    },
  },
  highlights: [
    {
      label: {
        en: "Short headlines and key numbers",
        vi: "Tiêu đề ngắn và số liệu chính",
      },
      text: {
        en: "AI;DR writes a short headline, a summary and up to four key numbers for each story in the brief, in English and Vietnamese. The first story has its numbers in a box. The others show up to two under the summary. Our code checks every number against the text the summary was written from, and drops a key number that is not there.",
        vi: "AI;DR viết tiêu đề ngắn, tóm tắt và tối đa bốn số liệu chính cho mỗi tin trong bản tin, bằng cả tiếng Anh và tiếng Việt. Tin đầu có ô số liệu riêng. Các tin khác hiện tối đa hai số liệu dưới phần tóm tắt. Mã của chúng tôi đối chiếu từng con số với nội dung dùng để viết, và bỏ số liệu không có trong đó.",
      },
      image: {
        src: "/releases/v0.1.36/home-card.webp",
        width: 1560,
        height: 1252,
        alt: {
          en: "The home card on aidr.today for Jan 2, 2027: the first story across the top with its four numbers in a box, then seven stories in two columns. Under story 4, Grok 5, are 83.44 FrontierRSI score and 1.8 trillion parameters.",
          vi: "Thẻ tin trên trang chủ aidr.today ngày 2/1/2027, bản tiếng Anh: tin đầu nằm ngang phía trên với ô bốn con số, bảy tin còn lại xếp hai cột. Dưới tin số 4 về Grok 5 là điểm FrontierRSI 83,44 và 1,8 nghìn tỷ tham số.",
        },
      },
      href: "/",
    },
    {
      label: {
        en: "Stories open in place",
        vi: "Tin mở ngay tại chỗ",
      },
      text: {
        en: "Click a story to see the rest of it without leaving the page: what is left to say, the other numbers, the original headline and every source as a link. The stories in the other column stay where they are, and you can keep several open.",
        vi: "Bấm vào một tin để xem phần còn lại mà không rời trang: nội dung viết thêm, các số liệu khác, tiêu đề gốc và liên kết tới mọi nguồn. Các tin ở cột bên cạnh vẫn đứng yên, và bạn có thể mở nhiều tin cùng lúc.",
      },
      image: {
        src: "/releases/v0.1.36/open-in-place.webp",
        width: 1560,
        height: 1282,
        alt: {
          en: "Story 4, Grok 5 tops FrontierRSI benchmark, open in the left column with more text, 220,000 Nvidia GPUs, 11 days training time, the original headline, its sources and a Read the story link, while the right column has not moved.",
          vi: "Tin số 4 về Grok 5 đang mở ở cột trái, có phần viết thêm, 220.000 GPU Nvidia, thời gian huấn luyện 11 ngày, tiêu đề gốc, các nguồn và liên kết đọc tin, còn cột phải vẫn đứng yên.",
        },
      },
      href: "/",
    },
    {
      label: {
        en: "An order that follows you",
        vi: "Thứ tự theo bạn",
      },
      text: {
        en: 'The first three stories are the same for everyone. After them come the topics you pick and the kinds of stories you open, and stories you hid stay out. A story that moved up says why, such as "You follow Agents & tools".',
        vi: 'Ba tin đầu giống nhau với mọi người. Sau đó là các chủ đề bạn chọn và loại tin bạn hay mở, còn tin bạn đã ẩn thì không hiện lại. Tin nào được đưa lên sẽ ghi rõ lý do, ví dụ "Bạn theo dõi Agent và công cụ".',
      },
      image: {
        src: "/releases/v0.1.36/your-order.webp",
        width: 1560,
        height: 1062,
        alt: {
          en: "The home card for a reader who follows Agents & tools: Grok and Cursor collect prompts sent to local models has moved up to number 4, and its last line says You follow Agents & tools.",
          vi: "Thẻ tin của một bạn đọc theo dõi Agent và công cụ: tin về Grok và Cursor được đưa lên vị trí số 4, dòng cuối của tin ghi You follow Agents & tools.",
        },
      },
      href: "/",
    },
    {
      label: {
        en: "Photos, Text or Titles",
        vi: "Ảnh, Chữ hoặc Tiêu đề",
      },
      text: {
        en: "The switches at the top of the card set how much you see. Photos has larger pictures, Text is the default, and Titles has headlines only. Next to them, pick how many stories the card shows.",
        vi: "Các nút ở đầu thẻ tin cho bạn chọn xem nhiều hay ít. Ảnh có hình lớn hơn, Chữ là mặc định, còn Tiêu đề chỉ hiện tiêu đề. Ngay bên cạnh là số tin hiện trong thẻ.",
      },
      image: {
        src: "/releases/v0.1.36/titles.webp",
        width: 1560,
        height: 780,
        alt: {
          en: "The home card in Titles view: eight numbered headlines with their topics, no summaries and no pictures.",
          vi: "Thẻ tin ở kiểu xem Tiêu đề: tám tiêu đề đánh số kèm chủ đề, không có tóm tắt và không có ảnh.",
        },
      },
      href: "/",
    },
    {
      label: {
        en: "Mix, List or Grid",
        vi: "Trộn, Danh sách hoặc Lưới",
      },
      text: {
        en: "Three icons beside the date change the whole feed. Mix is the new card. List has one story per row, and Grid has a card for each story. On a phone the choice is in Aa. Your choice is kept for the next visit.",
        vi: "Ba biểu tượng cùng hàng với ngày đổi cách xem của cả trang. Trộn là thẻ tin mới, Danh sách xếp mỗi tin một dòng, Lưới cho mỗi tin một thẻ. Trên điện thoại, mục này nằm trong Aa. Lần sau vào lại, trang vẫn giữ lựa chọn của bạn.",
      },
      image: {
        src: "/releases/v0.1.36/grid.webp",
        width: 1560,
        height: 1042,
        alt: {
          en: "The home page in Grid view on Jan 2, 2027: six story cards in three columns, each with a picture or topic icon, its source, age, headline and summary.",
          vi: "Trang chủ ở kiểu xem Lưới ngày 2/1/2027: sáu thẻ tin xếp ba cột, mỗi thẻ có ảnh hoặc biểu tượng chủ đề, nguồn, thời gian, tiêu đề và tóm tắt.",
        },
      },
      href: "/",
    },
    {
      label: {
        en: "See how many people opened a story",
        vi: "Xem bao nhiêu lượt mở mỗi tin",
      },
      text: {
        en: "The small eye beside a story is its view count. It adds up opens on the website, in the Chrome extension and in the iPhone app, and leaves out bots.",
        vi: "Biểu tượng con mắt cạnh mỗi tin là số lượt xem. Con số này gộp lượt mở trên web, tiện ích Chrome và ứng dụng iPhone, không tính bot.",
      },
    },
  ],
  changes: [
    {
      kind: "feature",
      scope: "web",
      text: {
        en: "The home brief is one card with short headlines, summaries and key numbers, and stories open in place.",
        vi: "Bản tin trên trang chủ là một thẻ có tiêu đề ngắn, tóm tắt và số liệu chính, tin mở ngay tại chỗ.",
      },
      commit: "8b5e75f9",
      pr: 1687,
    },
    {
      kind: "feature",
      scope: "web",
      text: {
        en: "Pick Mix, List or Grid for the feed. The choice is saved.",
        vi: "Chọn cách xem Trộn, Danh sách hoặc Lưới. Trang ghi nhớ lựa chọn này.",
      },
      commit: "214f4df5",
    },
    {
      kind: "feature",
      scope: "web",
      text: {
        en: "Each story shows one view count for the website, the Chrome extension and the app.",
        vi: "Mỗi tin có một số lượt xem chung cho web, tiện ích Chrome và ứng dụng.",
      },
      commit: "84cce410",
    },
    {
      kind: "feature",
      scope: "web",
      text: {
        en: "A link to the home page now previews with a drawing of many lines sorting into a ranked list.",
        vi: "Liên kết tới trang chủ giờ có ảnh xem trước mới: nhiều nét vẽ tự xếp thành danh sách có thứ hạng.",
      },
      commit: "abb0aa7b",
    },
    {
      kind: "feature",
      scope: "web",
      text: {
        en: "Search engines get sitemaps for papers, models and benchmarks.",
        vi: "Công cụ tìm kiếm có sitemap riêng cho bài báo, model và benchmark.",
      },
      commit: "fc6339e6",
    },
    {
      kind: "fix",
      scope: "web",
      text: {
        en: "Key numbers show only real figures, never a model name or a year alone, and English ones use a decimal point.",
        vi: "Số liệu chính chỉ gồm con số thật, không còn tên model hay một năm đứng riêng, và bản tiếng Anh dùng dấu chấm thập phân.",
      },
      commit: "5732d29e",
      pr: 1689,
    },
    {
      kind: "fix",
      scope: "web",
      text: {
        en: "A paper's page stays up after the paper leaves the day's board, so links you shared keep working.",
        vi: "Trang của bài báo vẫn còn sau khi bài rời bảng trong ngày, nên liên kết bạn đã chia sẻ vẫn mở được.",
      },
      commit: "e4918bf5",
    },
    {
      kind: "fix",
      scope: "web",
      text: {
        en: "Model and benchmark pages can appear in search results.",
        vi: "Trang model và benchmark có thể xuất hiện trong kết quả tìm kiếm.",
      },
      commit: "6f1c1f53",
    },
    {
      kind: "fix",
      scope: "web",
      text: {
        en: "Links inside the site keep your language and no longer redirect.",
        vi: "Liên kết trong trang giữ đúng ngôn ngữ của bạn và không còn bị chuyển hướng.",
      },
      commit: "ff190c16",
    },
  ],
};
