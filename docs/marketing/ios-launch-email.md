# iOS app announcement email

Draft for existing subscribers, one mail campaign per language, picked by the subscriber's language. Not sent. Sending is the owner's call, and only after the build with the one-tap link is on the App Store.

The button links to https://aidr.today/app. That redirect drops UTM tags, so installs are counted in App Store Connect (`apps/ios/scripts/asc-analytics.mjs`).

Every claim comes from `apps/ios/AppStore/screenshots.md` (tabs, share as image, notifications), `apps/ios/AppStore/privacy.md` (sign-in is optional) and `StoryActions.swift` (one tap to the original). Notifications are local, so the copy promises no instant delivery.

## English

**Subject**

 AI;DR is now an iPhone app
**Preheader**  The same daily edition, one story at a time.

```md
You read AI;DR by email. It now also has an iPhone app.

![AI;DR on iPhone: the feed, today's ranked stories, and share as image](https://aidr.today/media/ios/mail/app-shots-en.jpg)

- **Today** shows the day's ranked stories with a picture and one short summary each.
- **Feed** is one story per swipe.
- **Weeks and Calendar** open any past edition.
- **One tap** takes you from a story to the original article.
- Read in English or Vietnamese, and set a time for the daily edition notification.

Sign-in is optional. The email keeps coming either way.

[![Download on the App Store](https://aidr.today/media/ios/mail/app-store-badge-en.png)](https://aidr.today/app){w=150}
```

**CTA label**  Get the iPhone app
**CTA URL**  https://aidr.today/app

## Vietnamese

**Subject**  AI;DR đã có app cho iPhone
**Preheader**  Bản tin mỗi ngày, mỗi lần một tin.

```md
Bạn đang đọc AI;DR qua email. Giờ AI;DR có thêm app cho iPhone.

![AI;DR trên iPhone: feed, các tin trong ngày đã xếp hạng, và chia sẻ ảnh](https://aidr.today/media/ios/mail/app-shots-vi.jpg)

- **Hôm nay**: các tin trong ngày đã xếp hạng, mỗi tin có ảnh và một dòng tóm tắt.
- **Feed**: mỗi lần vuốt một tin.
- **Tuần và Lịch**: mở lại bất kỳ bản tin cũ nào.
- **Một chạm** từ tin sang bài gốc.
- Đọc bằng tiếng Anh hoặc tiếng Việt, và chọn giờ nhận thông báo bản tin mỗi ngày.

Đăng nhập là tùy chọn. Email vẫn đến như cũ.

[![Tải về trên App Store](https://aidr.today/media/ios/mail/app-store-badge-vi.png)](https://aidr.today/app){w=150}
```

**CTA label**  Tải app cho iPhone
**CTA URL**  https://aidr.today/app
