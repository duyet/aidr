import type { Release } from "../../lib/releases/types";

export const release: Release = {
  version: "0.1.22",
  date: "2026-12-01",
  from: "2026-11-30",
  to: "2026-12-01",
  compare: { base: "web-v0.1.21", head: "web-v0.1.22" },
  title: {
    en: "See what is new since your last look",
    vi: "Biết ngay tin nào mới từ lần xem trước",
  },
  intro: {
    en: "Come back to a day and the list now marks each story you have not seen yet, and each story that climbed. The ranked list shows a small picture next to each story, and Aa opens on the settings people change most.",
    vi: "Khi bạn quay lại một ngày, danh sách giờ đánh dấu những tin bạn chưa xem và những tin vừa lên hạng. Danh sách xếp hạng có ảnh nhỏ cạnh mỗi tin, còn Aa mở ra đúng những tùy chọn hay được đổi nhất.",
  },
  stats: [
    { value: "9", label: { en: "changes", vi: "thay đổi" } },
    { value: "1", label: { en: "feature", vi: "tính năng" } },
    {
      value: "3",
      label: {
        en: "places with the marks: site, new tab, iPhone",
        vi: "nơi có nhãn: web, tab mới, iPhone",
      },
    },
  ],
  cover: {
    src: "/releases/v0.1.22/cover.webp",
    width: 1040,
    height: 300,
    alt: {
      en: "The first ranked stories on the aidr.today day page for Wednesday, Dec 2, 2026, each row with its headline, topic, publisher and a small picture on the right.",
      vi: "Các tin xếp hạng đầu tiên trên trang ngày thứ Tư 2/12/2026 của aidr.today. Mỗi dòng có tiêu đề, chủ đề, trang nguồn và một ảnh nhỏ bên phải.",
    },
  },
  highlights: [
    {
      label: { en: "New and Up marks", vi: "Nhãn Mới và Lên" },
      text: {
        en: "Your browser remembers the order you last saw for each day. On your next visit, a story that was not there gets a New mark, and one that rose three places or entered the top five gets an Up mark. Your first look at a day shows no marks.",
        vi: "Trình duyệt ghi nhớ thứ tự tin bạn xem lần trước cho từng ngày. Lần ghé sau, tin chưa có trước đó được gắn nhãn Mới, còn tin tăng ba bậc hoặc vào top năm được gắn nhãn Lên. Lần đầu xem một ngày thì chưa có nhãn nào.",
      },
      href: "/",
    },
    {
      label: {
        en: "Pictures in the ranked list",
        vi: "Ảnh nhỏ trong danh sách xếp hạng",
      },
      text: {
        en: "Each row in the ranked list shows the story's picture on the right, so you can scan the day faster. Turn it off under Aa, Thumbnails.",
        vi: "Mỗi dòng trong danh sách xếp hạng có ảnh của tin ở bên phải, giúp bạn lướt nhanh hơn. Muốn tắt thì vào Aa, mục Ảnh nhỏ.",
      },
      href: "/",
    },
    {
      label: {
        en: "Aa opens on what you change most",
        vi: "Aa mở đúng tùy chọn hay dùng",
      },
      text: {
        en: "The reader settings now start with the look, light or dark, and the text size. The rest sits below them.",
        vi: "Phần tùy chỉnh giờ bắt đầu bằng kiểu hiển thị, chế độ sáng hay tối và cỡ chữ. Các tùy chọn còn lại nằm bên dưới.",
      },
      href: "/",
    },
  ],
  changes: [
    {
      kind: "feature",
      scope: "web",
      text: {
        en: "The ranked list shows thumbnails, Aa opens on the look, mode and text size, and stories that are new or moved up since your last visit get a New or Up mark. The Chrome new tab and the iPhone app show the same marks.",
        vi: "Danh sách xếp hạng có ảnh nhỏ, Aa mở ra kiểu hiển thị, chế độ sáng tối và cỡ chữ, còn tin mới hoặc vừa lên hạng từ lần xem trước được gắn nhãn Mới hoặc Lên. Tab mới trên Chrome và ứng dụng iPhone cũng có các nhãn này.",
      },
      commit: "7a92807",
      pr: 1182,
    },
  ],
};
