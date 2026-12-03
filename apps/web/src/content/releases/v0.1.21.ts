import type { Release } from "../../lib/releases/types";

export const release: Release = {
  version: "0.1.21",
  date: "2026-11-30",
  from: "2026-11-30",
  to: "2026-11-30",
  compare: { base: "web-v0.1.20", head: "web-v0.1.21" },
  title: {
    en: "The daily video comes back",
    vi: "Video mỗi ngày đã quay lại",
  },
  intro: {
    en: "From Oct 18, most English day pages had no video. The step that writes the video's script stopped whenever a headline repeated the first spoken line, so the day's video never reached YouTube. Now the script picks another line and the video goes out.",
    vi: "Từ 18/10, phần lớn trang ngày tiếng Anh không có video. Bước viết kịch bản video bị dừng mỗi khi tiêu đề lặp lại câu nói đầu tiên, nên video của ngày đó không bao giờ lên YouTube. Giờ kịch bản sẽ chọn một câu khác và video vẫn được đăng.",
  },
  stats: [
    { value: "1", label: { en: "fix", vi: "bản sửa lỗi" } },
    {
      value: "6",
      label: {
        en: "weeks when most English day pages had no video",
        vi: "tuần phần lớn trang ngày tiếng Anh không có video",
      },
    },
  ],
  cover: {
    src: "/releases/v0.1.21/cover.webp",
    width: 1440,
    height: 900,
    alt: {
      en: "The aidr.today day page for Wednesday, Dec 2, 2026, with the AI;DR Daily video at the top and the first AI;DR stories of the day beside it.",
      vi: "Trang ngày thứ Tư 2/12/2026 của aidr.today. Video AI;DR Daily nằm trên cùng, bên cạnh là những tin AI;DR đầu tiên của ngày.",
    },
  },
  highlights: [
    {
      label: { en: "A script for every day", vi: "Ngày nào cũng có kịch bản" },
      text: {
        en: "The video's on-screen title must add something the first spoken line does not say. When every title the models wrote repeated it, the run stopped before upload. Now it uses a later line from the script, and if none fits, the line “See the ranked brief”, so the video still gets made.",
        vi: "Tiêu đề trên màn hình phải nói thêm điều câu thoại đầu chưa nói. Khi mọi tiêu đề model viết ra đều lặp lại câu đó, lượt chạy dừng trước khi tải lên. Giờ nó lấy một câu sau trong kịch bản, và nếu không câu nào hợp thì dùng câu “See the ranked brief”, nên video vẫn được làm.",
      },
      href: "/date/2026-12-02",
    },
    {
      label: { en: "Missing days fill in", vi: "Bù dần những ngày còn thiếu" },
      text: {
        en: "A daily job uploads the videos that were missed, oldest day first, a few each day within YouTube's upload limit. Day pages show each video as it lands.",
        vi: "Mỗi ngày có một lượt tải lên những video bị thiếu, bắt đầu từ ngày cũ nhất, vài video một ngày trong giới hạn tải lên của YouTube. Video nào lên xong sẽ hiện trên trang ngày tương ứng.",
      },
      href: "/calendar",
    },
  ],
  changes: [
    {
      kind: "fix",
      scope: "video",
      text: {
        en: "The daily video keeps its script when a headline repeats the first spoken line, so it uploads to YouTube and shows on the day page again.",
        vi: "Video mỗi ngày vẫn giữ kịch bản khi tiêu đề lặp lại câu thoại đầu tiên, nên lại được tải lên YouTube và hiện trên trang ngày.",
      },
      commit: "1f0b3b5",
      pr: 1170,
    },
  ],
};
