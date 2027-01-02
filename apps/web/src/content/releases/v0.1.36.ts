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
    en: "Most stories on the home page now have a short headline, a summary of one or two sentences and, when the source has them, key numbers. Click one and the rest opens right there. After the first three stories, the order follows the topics you pick and what you read.",
    vi: "Phần lớn tin trên trang chủ giờ có tiêu đề ngắn, tóm tắt một hai câu và số liệu chính nếu nguồn có. Bấm vào tin, phần còn lại mở ra ngay tại chỗ. Sau ba tin đầu, thứ tự tin theo chủ đề bạn chọn và những gì bạn đọc.",
  },
  stats: [
    {
      value: "4",
      label: {
        en: "key numbers per story, at most",
        vi: "số liệu chính tối đa mỗi tin",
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
    height: 878,
    alt: {
      en: "One story, four key numbers: the first story of Jan 2, 2027 on aidr.today, code-vad achieves SOTA accuracy with only 18 KiB of C code, with its summary and four key numbers (17.9 KiB, 1,532, 857, 0.00125).",
      vi: "Ảnh bìa tiếng Anh ghi One story, four key numbers: tin đầu ngày 2/1/2027 trên aidr.today về code-vad chỉ với 18 KiB mã C, kèm tóm tắt và bốn số liệu chính (17,9 KiB, 1.532, 857, 0,00125).",
    },
  },
  highlights: [
    {
      label: {
        en: "Short headlines and key numbers",
        vi: "Tiêu đề ngắn và số liệu chính",
      },
      text: {
        en: "AI;DR writes a short headline, a summary and up to four key numbers for the stories in the brief, in English and Vietnamese. A story that has none yet shows its usual headline. The first story has its numbers in a box. The others show up to two under the summary. Our code checks every number against the text the summary was written from, and drops a key number that is not there.",
        vi: "AI;DR viết tiêu đề ngắn, tóm tắt và tối đa bốn số liệu chính cho các tin trong bản tin, bằng cả tiếng Anh và tiếng Việt. Tin nào chưa có thì vẫn hiện tiêu đề như trước. Tin đầu có ô số liệu riêng. Các tin khác hiện tối đa hai số liệu dưới phần tóm tắt. Mã của chúng tôi đối chiếu từng con số với nội dung dùng để viết, và bỏ số liệu không có trong đó.",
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
          en: "The home card in Titles view: eight numbered headlines, most with their topic, no summaries and no pictures.",
          vi: "Thẻ tin ở kiểu xem Tiêu đề: tám tiêu đề đánh số, phần lớn kèm chủ đề, không có tóm tắt và không có ảnh.",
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
        en: "Three icons in the same row as the date change the whole feed. Mix is the new card. List has compact numbered rows and Grid has picture cards, both with the full headlines. On a phone the choice is in Aa. Your choice is kept for the next visit.",
        vi: "Ba biểu tượng cùng hàng với ngày đổi cách xem của cả trang. Trộn là thẻ tin mới, Danh sách là các dòng đánh số gọn, Lưới là các thẻ có ảnh, cả hai dùng tiêu đề đầy đủ. Trên điện thoại, mục này nằm trong Aa. Lần sau vào lại, trang vẫn giữ lựa chọn của bạn.",
      },
      image: {
        src: "/releases/v0.1.36/grid.webp",
        width: 1560,
        height: 602,
        alt: {
          en: "The home page in Grid view on Jan 2, 2027: three cards side by side. The first and third have a source, age, headline and summary, and the middle one has only a headline.",
          vi: "Trang chủ ở kiểu xem Lưới ngày 2/1/2027: ba thẻ xếp cạnh nhau. Thẻ đầu và thẻ thứ ba có nguồn, thời gian, tiêu đề và tóm tắt, thẻ giữa chỉ có tiêu đề.",
        },
      },
      href: "/",
    },
    {
      label: {
        en: "See how often a story was opened",
        vi: "Số lượt mở của mỗi tin",
      },
      text: {
        en: "The small eye beside a story is its view count. It adds up opens on the website, in the Chrome extension and in the iPhone app, and leaves out known bots. Counting began on Jan 1, 2027.",
        vi: "Biểu tượng con mắt cạnh mỗi tin là số lượt xem. Con số này gộp lượt mở trên web, tiện ích Chrome và ứng dụng iPhone, không tính các bot đã biết, và bắt đầu đếm từ ngày 1/1/2027.",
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
        en: "The Privacy link in the footer keeps your language.",
        vi: "Liên kết Quyền riêng tư ở chân trang giữ đúng ngôn ngữ của bạn.",
      },
      commit: "39645564",
      pr: 1650,
    },
  ],
};
