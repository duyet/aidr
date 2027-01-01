import { Link } from "@tanstack/react-router";
import { SITE_URL } from "../lib/site";
import { ContentPage, PageSection } from "./ContentPage";

const strong = "text-foreground";

export function PrivacyVi() {
  return (
    <ContentPage
      lang="vi"
      title="Quyền riêng tư"
      lede={
        <>
          Có hiệu lực từ 23 tháng 12 năm 2026. Chính sách này áp dụng cho{" "}
          <a href={SITE_URL}>{SITE_URL}</a>, tiện ích Chrome aidr (trang tab
          mới) và ứng dụng AI;DR cho iPhone. Liên hệ{" "}
          <a href="mailto:me@duyet.net">me@duyet.net</a>.
        </>
      }
    >
      <PageSection title="Mục đích duy nhất của tiện ích">
        <p>
          Tiện ích thay trang tab mới của Chrome bằng bản tin AI;DR công khai và
          các tin hàng đầu từ aidr.today. Tiện ích không làm gì khác.
        </p>
      </PageSection>

      <PageSection title="Chúng tôi thu thập gì">
        <ul>
          <li>
            <strong className={strong}>Nội dung website.</strong> Tiện ích lấy
            JSON công khai từ <code>https://aidr.today/api/public</code> và, khi
            có, <code>/api/feed</code>. Dữ liệu gồm tiêu đề, đường dẫn, tóm tắt,
            thẻ chủ đề và đường dẫn ảnh thu nhỏ vốn đã có trên website. Đây
            không phải lịch sử duyệt web của bạn.
          </li>
          <li>
            <strong className={strong}>Cài đặt đọc.</strong> Website lưu cài đặt
            hiển thị, các chủ đề bạn chọn và lựa chọn "Chỉ chủ đề của tôi" trong{" "}
            <code>localStorage</code> của trình duyệt này, cùng thứ tự website
            hiển thị các tin của mỗi ngày lần gần nhất để đánh dấu tin nào lên
            hay xuống. Ngôn ngữ của bạn cũng được giữ trong một cookie của chính
            website, <code>news_lang</code>, trong một năm, để máy chủ gửi trang
            đúng ngôn ngữ. Chúng tôi không giữ bản sao cài đặt, chủ đề hay thứ
            tự đó. Những gì website học từ các tin bạn mở, ẩn hoặc muốn bớt cũng
            chỉ nằm trong trình duyệt này và không được gửi đi.
          </li>
          <li>
            <strong className={strong}>Báo lỗi và góp ý.</strong> Khi bạn báo
            lỗi một bài (tóm tắt, bản dịch, ảnh, video, đường dẫn hoặc phần AI
            giải thích), chúng tôi lưu bài nào và một lý do chọn từ danh sách cố
            định, kèm địa chỉ IP của bạn dưới dạng mã băm một chiều, không bao
            giờ lưu chính địa chỉ. Mã băm giúp đếm mỗi người đọc một lần và giới
            hạn 30 báo lỗi mỗi ngày. Bạn cũng có thể gửi góp ý bằng chữ: tối đa
            500 ký tự, tối đa 3 lần mỗi ngày. Chúng tôi xóa phần chữ sau 90 ngày
            và phần còn lại của báo lỗi sau một năm. Phần chữ không được đưa cho
            mô hình nào và không bao giờ được chép vào một issue công khai, nên
            đừng ghi thông tin cá nhân vào đó.
          </li>
          <li>
            <strong className={strong}>Số liệu lưu lượng của website.</strong>{" "}
            Mỗi ngày một lần, chúng tôi đọc lại từ Google Analytics 4 số lượt
            xem trang, số người dùng hoạt động theo ngày và theo tháng, các
            trang hàng đầu và nguồn truy cập để hiển thị ở trang Pipeline. Chúng
            tôi chỉ lưu các số tổng này, không bao giờ lưu địa chỉ IP hay mã
            khách. Website cũng đếm theo từng tin và từng ngày số lần một tin
            được mở hoặc liên kết nguồn của nó được bấm. Mỗi số đếm được lưu
            cùng kênh mà lượt truy cập đến từ đó (ví dụ Telegram, email hay
            Facebook, đọc từ thẻ <code>ref</code> hoặc <code>utm_*</code> trên
            liên kết) và không kèm mã định danh khách, cookie hay địa chỉ IP. Để
            mỗi tin chỉ được đếm một lần cho mỗi thẻ trình duyệt và mỗi ngày,
            trình duyệt của bạn giữ một khóa cho mỗi tin trong{" "}
            <code>sessionStorage</code>, và xóa khi đóng thẻ. AI;DR không bao
            giờ lưu địa chỉ IP của bạn. Để một máy khách không thể làm phồng số
            đếm, bộ giới hạn tốc độ của Cloudflare giữ một bộ đếm một phút cho
            địa chỉ IP của bạn, tin và hành động, tại điểm Cloudflare gần nhất.
            Mở một tin trên website, trong tiện ích Chrome hoặc trong ứng dụng
            iPhone cộng một vào số lượt xem công khai của tin đó. Số này không
            lưu gì về người đọc. Ứng dụng chỉ cộng khi Cài đặt, Quyền riêng tư,
            Chia sẻ số liệu sử dụng ẩn danh đang bật. Số công khai chỉ tính lượt
            mở của người: một lần chạm để mở tin, hoặc một trang tin mà sau đó
            có người chạm, gõ hoặc cuộn. Trang tải mà không có hành động thì
            được để riêng và không hiện ra. Bot không được tính. Mỗi trang cũng
            cộng một vào số tổng theo ngày cho loại trang (trang chủ, một tin,
            một ngày, và các loại khác, không bao giờ là địa chỉ đầy đủ), đúng
            một lớp: người, bot, hoặc chưa rõ. Nếu sau đó bạn chạm, gõ hoặc
            cuộn, chính lượt đó chuyển từ chưa rõ sang người và không bị đếm hai
            lần. Chuỗi trình duyệt của bot, trình duyệt tự động, hoặc bot mà
            Cloudflare đã xác minh là lớp bot. Các số tổng này không lưu gì về
            người đọc, và một bộ đếm một phút thứ hai cho địa chỉ IP của bạn
            giới hạn chúng. Bot không chạy script thì không có trong đó. Cùng
            những lượt mở này cũng đổi thứ tự các tin trong một ngày trên trang
            chủ. Lượt mở chỉ nhân điểm của tin lên tối đa 1,03 lần, đủ để đổi
            vài vị trí và do đó đưa tin vào hoặc ra khỏi 30 tin đầu. Chúng không
            bao giờ thêm hay bớt một tin khỏi một ngày, một nguồn cấp, bản tin
            hằng ngày hay một bài đăng. Website cũng so sánh hai phiên bản của
            một chi tiết thiết kế nhỏ. Trình duyệt của bạn chọn ngẫu nhiên một
            phiên bản và giữ lựa chọn đó trong <code>localStorage</code>. Sau
            khi bạn chạm, gõ phím hoặc cuộn trang, trình duyệt cộng một vào số
            đếm theo ngày của phiên bản đó, và thêm một nếu sau đó bạn mở một
            tin, chọn chủ đề hoặc đăng ký. Số đếm không chứa mã khách, cookie
            hay địa chỉ IP, và cùng bộ giới hạn một phút ở trên được áp dụng.
            Tiện ích không tải công cụ phân tích nào. Khi bạn mở tab mới của nó,
            đổi ngôn ngữ, đổi mục hoặc bấm một liên kết theo dõi trên đó, tiện
            ích gửi một yêu cầu ẩn danh tới aidr.today, và chúng tôi cộng một
            vào số đếm theo ngày cho sự kiện đó (kèm kênh hoặc ngôn ngữ, với một
            lượt bấm hay một lần đổi). Số đếm không chứa mã cài đặt, cookie hay
            địa chỉ IP, và bộ giới hạn tốc độ của Cloudflare giữ bộ đếm một phút
            cho địa chỉ IP của bạn như trên.
          </li>
          <li>
            <strong className={strong}>Dịch vụ phân tích trên website.</strong>{" "}
            Website không có biểu ngữ xin đồng ý, và các dịch vụ này tải cho mọi
            khách vài giây sau khi trang hiện ra. Mỗi dịch vụ nhận địa chỉ IP và
            thông tin trình duyệt của bạn cùng các yêu cầu, như mọi máy chủ.
            <ul>
              <li>
                Google Analytics 4 đặt cookie <code>_ga</code> và đếm lượt xem
                trang, thời gian một trang được mở và các sự kiện nêu bên dưới.
                Khi cổng thẻ (tag gateway) được bật cho tên miền, nó tải qua
                Cloudflare Google tag gateway.
              </li>
              <li>
                PostHog đặt một cookie và một mục <code>localStorage</code> chứa
                mã khách ngẫu nhiên, rồi ghi lượt xem trang và các sự kiện tương
                tự. PostHog cũng tự động bắt các lượt bấm và thay đổi biểu mẫu
                trên phần tử tương tác, bắt các lỗi chưa được xử lý, và có thể
                ghi lại phiên (session replay) cách bạn dùng một trang khi tính
                năng này được bật trong cài đặt dự án PostHog. Địa chỉ liên kết
                và địa chỉ yêu cầu được xóa chuỗi tìm kiếm và token trước khi
                gửi, và bản ghi phiên che địa chỉ yêu cầu theo cách tương tự.
              </li>
              <li>
                Jitsu, bộ thu thập do chúng tôi tự chạy tại j.duyet.net, nhận
                một sự kiện cho mỗi lần tải trang, gồm đường dẫn trang, trang
                giới thiệu và thông tin trình duyệt của bạn.
              </li>
              <li>
                Seline, bộ đếm lượt xem trang, chỉ chạy khi chúng tôi bật nó.
              </li>
            </ul>
            Các sự kiện gồm trang bạn mở, lượt bấm trên thanh điều hướng và liên
            kết theo dõi, tin bạn mở hoặc liên kết nguồn bạn bấm, chủ đề bạn
            chọn, độ dài (không phải nội dung) của một lượt tìm kiếm, một cài
            đặt bạn đổi, tiến trình đăng ký và thời gian tải trang (Core Web
            Vitals, đo trong trình duyệt và gửi tới Google Analytics 4 và
            PostHog). Nội dung tìm kiếm và token đăng ký được xóa khỏi địa chỉ
            trang mà website chuyển cho các dịch vụ này. Google Analytics vẫn có
            thể tự ghi một từ khóa tìm kiếm khi tùy chọn tìm kiếm trong site của
            nó đang bật. Các dịch vụ giữ dữ liệu đó theo chính sách riêng của
            họ. Để tránh chúng, hãy chặn cookie và script của họ trong trình
            duyệt hoặc dùng trình chặn nội dung. Website vẫn chạy bình thường
            khi không có chúng.
          </li>
          <li>
            <strong className={strong}>
              Bình chọn, đề xuất và tin bạn gửi.
            </strong>{" "}
            Bình chọn một tin, đề xuất sửa bản dịch và gửi một tin trên website
            đều cần tài khoản. Chúng tôi lưu tin đó, lượt bình chọn hoặc nội
            dung hay liên kết bạn viết, và mã tài khoản của bạn. Với một đề xuất
            hoặc một tin, chúng tôi còn lưu tên trên tài khoản và địa chỉ IP của
            bạn dưới dạng mã băm một chiều, không bao giờ lưu chính địa chỉ. Một
            lượt bình chọn được tính vào thứ hạng của tin đó. Một đề xuất hoặc
            một tin được kiểm tra tự động trước khi nó có thể thay đổi bất cứ
            điều gì.
          </li>
          <li>
            <strong className={strong}>Tìm kiếm.</strong> Khi tính năng tìm theo
            nghĩa được bật, từ bạn tìm được gửi tới Cloudflare Workers AI để đổi
            thành các con số mà chúng tôi so với các tin của mình. Chúng tôi
            không lưu từ bạn tìm: một lượt tìm lặp lại được nhận ra bằng mã băm
            một chiều, và mã này bị xóa sau vài giờ. Bộ giới hạn tốc độ của
            Cloudflare giữ một bộ đếm một phút cho mã băm của địa chỉ IP của
            bạn.
          </li>
          <li>
            <strong className={strong}>Đăng nhập.</strong> Các trang đăng nhập,
            và mọi trang khi bạn đang có phiên đăng nhập, tải Clerk. Clerk đặt
            cookie phiên riêng của nó để giữ bạn đăng nhập.
          </li>
          <li>
            <strong className={strong}>Số đếm yêu cầu tổng hợp.</strong> Với mỗi
            yêu cầu tới các nguồn cấp RSS, API công khai, máy chủ MCP,{" "}
            <code>llms.txt</code> và các trang Markdown, chúng tôi thêm một điểm
            dữ liệu vào bộ dữ liệu Cloudflare Analytics Engine. Điểm dữ liệu gồm
            loại yêu cầu, đường dẫn đã bỏ mã và ngày, tên công cụ MCP, mã trạng
            thái phản hồi và một loại máy khách ở mức đại khái (máy khách MCP,
            trình đọc nguồn cấp, trình duyệt, bot hoặc loại khác). Nó không chứa
            địa chỉ IP, user agent, chuỗi truy vấn hay mã định danh, và chỉ dùng
            để biết mỗi kênh được đọc nhiều hay ít.
          </li>
          <li>
            <strong className={strong}>Cài đặt và bộ nhớ đệm cục bộ.</strong>{" "}
            Giao diện, ngôn ngữ và bản sao của bản tin gần nhất nằm trong{" "}
            <code>chrome.storage</code> trên thiết bị của bạn, để tab mới vẫn có
            tin khi bạn offline.
          </li>
          <li>
            <strong className={strong}>Đóng góp qua email.</strong> Nếu bạn đăng
            nhập và gửi thư tới submit@aidr.today, chúng tôi giữ phần chữ bạn
            viết (không gồm thư trích dẫn hay tệp đính kèm), các liên kết trong
            đó và địa chỉ gửi cho tới khi chúng tôi xác nhận đã nhận. Sau đó
            chúng tôi bỏ địa chỉ. Phần chữ được giữ làm bình luận sẽ bị xóa sau
            90 ngày. Thư từ địa chỉ không có tài khoản không được giữ nội dung,
            chỉ giữ một lý do và một mã băm.
          </li>
          <li>
            <strong className={strong}>Bản tin qua email.</strong> Nếu bạn đăng
            ký, chúng tôi giữ địa chỉ email, ngôn ngữ, cài đặt gửi, trang bạn
            đăng ký từ đó, nhật ký các thư đã gửi cho bạn và các lượt bình chọn
            “có ích không” của bạn, gắn với token hủy đăng ký của bạn. Hủy đăng
            ký xóa toàn bộ những dữ liệu này cùng lúc. Không còn gì về bạn ở
            lại.
          </li>
        </ul>
        <p>
          Không quảng cáo và không bán dữ liệu. Tài khoản chỉ tồn tại trên
          website. Chúng tôi chỉ dùng dữ liệu để vận hành và xếp hạng bản tin,
          báo cáo số liệu lưu lượng tổng và xử lý những gì bạn gửi cho chúng
          tôi.
        </p>
      </PageSection>

      <PageSection title="Quyền của tiện ích">
        <ul>
          <li>
            <code>storage</code> lưu cài đặt và bộ nhớ đệm bản tin cục bộ.
          </li>
          <li>
            <code>https://aidr.today/*</code> lấy bản tin công khai. Không có
            máy chủ nào khác.
          </li>
          <li>
            <code>localhost</code> và <code>127.0.0.1</code> là tùy chọn, chỉ
            dùng để trỏ tiện ích tới một Worker chạy cục bộ. Chrome sẽ hỏi
            trước.
          </li>
        </ul>
      </PageSection>

      <PageSection title="Mã tải từ xa">
        <p>
          Toàn bộ mã của tiện ích nằm trong gói cài đặt. Các trang tab mới không
          bao giờ tải script từ mạng.
        </p>
      </PageSection>

      <PageSection title="Ứng dụng iPhone" id="iphone-app">
        <ul>
          <li>
            Đọc tin không cần tài khoản. Đăng nhập là tùy chọn; nếu đăng nhập,
            Clerk, dịch vụ đăng nhập của chúng tôi, nhận địa chỉ email, tên và
            mã tài khoản của bạn. Ứng dụng không tải mã phân tích, quảng cáo hay
            theo dõi của bên thứ ba, và không xin quyền theo dõi bạn. Gợi ý tin
            mở aidr.today/contribute trong khung Safari ngay trong ứng dụng, nơi
            việc gửi một tin cần tài khoản aidr.today trên website. Các trang
            của aidr.today mở trong khung đó, như trang một tin, Đóng góp, Quyền
            riêng tư hay Hỗ trợ, là trang website, nên các dịch vụ phân tích của
            website nêu ở trên áp dụng ở đó. Bạn có thể xóa tài khoản bất cứ lúc
            nào tại{" "}
            <a href={`${SITE_URL}/account?lang=vi`}>{SITE_URL}/account</a>, hoặc
            trong ứng dụng ở Cài đặt, Quyền riêng tư, Xóa tài khoản.
          </li>
          <li>
            Ứng dụng lấy bản tin công khai từ aidr.today. Như mọi máy chủ,
            aidr.today nhận địa chỉ IP của bạn trong mỗi yêu cầu và không lưu
            nó. Mỗi yêu cầu mang tên và phiên bản của ứng dụng (ví dụ{" "}
            <code>ios/0.1.0+12</code>), và chúng tôi đếm yêu cầu API theo đường
            dẫn, mã trạng thái và phiên bản ứng dụng, không kèm mã định danh.
            Mỗi ngày một lần, ứng dụng cũng báo cho máy chủ biết nó đã được mở,
            không kèm mã định danh.
          </li>
          <li>
            Bản tin gần nhất và bộ nhớ đệm ảnh nằm trên iPhone của bạn. Khi chưa
            đăng nhập, cài đặt của ứng dụng (chủ đề, dòng tin, ngôn ngữ, giao
            diện, cỡ chữ và lựa chọn thông báo) cũng chỉ nằm trên iPhone và
            không được gửi đi. Khi bạn đăng nhập, các cài đặt này được lưu cùng
            tài khoản của bạn trên aidr.today, gắn với mã tài khoản, để các
            thiết bị khác đăng nhập cùng tài khoản nhận được chúng. Quyền nhận
            thông báo vẫn riêng cho từng máy và không bao giờ được lưu cùng tài
            khoản. Đăng xuất vẫn giữ bản trên iPhone. Xóa tài khoản là xóa các
            cài đặt đã lưu. Xóa ứng dụng là xóa dữ liệu trên iPhone. Việc đồng
            bộ không thêm số liệu phân tích nào.
          </li>
          <li>
            <strong className={strong}>Hỏi về tin này.</strong> Khi tính năng
            này được bật, người đọc đã đăng nhập có thể hỏi một mô hình AI về
            tin đang mở. Trước tiên ứng dụng cho bạn biết những gì sẽ được gửi
            và hỏi bạn có đồng ý không; trước lúc đó không có gì được gửi. Mỗi
            câu hỏi gửi tới aidr.today câu hỏi của bạn, tin đang đọc và ngôn
            ngữ. Máy chủ của chúng tôi chuyển cho một nhà cung cấp mô hình AI,
            qua AnyRouter (hiện là mô hình của DeepSeek và Google), câu hỏi, tin
            đó, vài tin nhắn gần nhất về tin đó, các ghi chú bạn nhờ nhớ và các
            chủ đề bạn hay hỏi, không kèm tên, email hay mã tài khoản của bạn.
            Khi câu trả lời cần tra cứu trên web, một truy vấn ngắn do mô hình
            viết được gửi tới Firecrawl, một dịch vụ tìm kiếm web, cũng không
            kèm tên, email hay mã tài khoản. Nếu tính năng tìm theo nghĩa đang
            bật, từ khóa mô hình dùng để tìm được gửi tới Cloudflare Workers AI.
            Xin đừng ghi thông tin cá nhân trong câu hỏi. Chúng tôi lưu câu hỏi,
            câu trả lời và chủ đề trong 90 ngày, tối đa 400 tin nhắn, và các ghi
            chú trong một năm, tối đa 20 ghi chú, gắn với mã tài khoản của bạn
            và tách riêng khỏi mọi người đọc khác. Chúng chỉ được dùng để trả
            lời bạn. Chúng tôi cũng đếm số câu hỏi của bạn trong ngày để giữ
            giới hạn hằng ngày. Bạn có thể xem và xóa tất cả trong ứng dụng ở
            Cài đặt, Quyền riêng tư, Hỏi về tin, và khi bạn xóa tài khoản thì
            chúng cũng bị xóa. Số đếm trong ngày được giữ tới ngày hôm sau. Câu
            trả lời của AI có thể sai, nên hãy kiểm tra các nguồn được dẫn.
          </li>
          <li>
            Ảnh thu nhỏ trong danh sách đi qua aidr.today. Ảnh lớn hơn, và ảnh
            trong thông báo bản tin hằng ngày, được tải từ máy chủ của nhà xuất
            bản, nơi nhận địa chỉ IP của bạn như mọi máy chủ web. Đọc bài gốc mở
            trang trong khung Safari ngay trong ứng dụng, nơi chính sách riêng
            của nhà xuất bản được áp dụng.
          </li>
          <li>
            Thông báo (bản tin hằng ngày, bản mới, tin đang nổi và bản tin tuần)
            được tạo ngay trên iPhone sau khi ứng dụng kiểm tra aidr.today. Ở
            các phiên bản ứng dụng có thông báo đẩy, tin đang nổi còn có thể đến
            dưới dạng thông báo đẩy từ máy chủ của chúng tôi, kèm một thông báo
            đẩy im lặng để ứng dụng làm mới khi có bản tin mới. Để làm việc đó,
            ứng dụng gửi cho aidr.today mã thông báo đẩy, một mã cài đặt ngẫu
            nhiên (chúng tôi chỉ lưu bản băm), ngôn ngữ, các loại thông báo bạn
            chọn, múi giờ và phiên bản ứng dụng. Không dữ liệu nào trong số này
            được gắn với tài khoản. Chúng được xóa khi bạn tắt thông báo, và mã
            thông báo đẩy không còn được dùng khi Apple báo là không hợp lệ. Lời
            nhắc hằng ngày vẫn là thông báo cục bộ. Bạn tắt từng loại trong ứng
            dụng, hoặc tắt hết trong Cài đặt iOS. Tab Feed có thể phát video
            AI;DR của ngày trong trình phát nhúng của YouTube
            (youtube-nocookie.com), mà ứng dụng tải trong một web view. YouTube
            nhận địa chỉ IP của bạn và áp dụng chính sách quyền riêng tư của
            Google. Chia sẻ dạng ảnh tạo ảnh ngay trên iPhone và không tải gì
            lên.
          </li>
          <li>
            Lựa chọn của bạn: tắt thông báo trong ứng dụng hoặc trong Cài đặt
            iOS, và xóa ứng dụng để xóa dữ liệu của nó. Chúng tôi không giữ gì
            về bạn trên máy chủ từ ứng dụng nếu bạn không đăng nhập. Bản đăng ký
            thông báo đẩy không chứa tên, email hay tài khoản.
          </li>
          <li>
            Số liệu sử dụng ẩn danh: trừ khi bạn tắt Cài đặt, Quyền riêng tư,
            Chia sẻ số liệu sử dụng ẩn danh, ứng dụng gửi các lượt đếm như mở
            ứng dụng, mở tin, chia sẻ hoặc thích tin, đổi ngôn ngữ hay bật tắt
            thông báo. Mỗi lượt chỉ có giá trị cố định: không có tin, tiêu đề,
            liên kết, tên, email hay vị trí. Chúng đi kèm một mã ngẫu nhiên do
            ứng dụng tạo trên iPhone của bạn, không phải tài khoản, mã quảng cáo
            hay mã nhà cung cấp của bạn, và mã này bị xóa khi bạn tắt công tắc.
            Ứng dụng gửi chúng tới aidr.today, nơi chuyển tiếp tới PostHog mà
            không kèm địa chỉ IP hay vị trí của bạn. Website dùng cùng dự án
            PostHog, và các sự kiện từ ứng dụng được đánh dấu là từ iOS. Khi
            công tắc đó đang bật, mở một tin cũng cộng một vào số lượt xem công
            khai của tin trên aidr.today, tính là người, vì một lần chạm bắt đầu
            nó. Số này không lưu gì về người đọc. Khi công tắc tắt, một lượt mở
            trong ứng dụng không được cộng. Ứng dụng cũng so sánh hai phiên bản
            của một chi tiết thiết kế nhỏ. Ứng dụng chọn ngẫu nhiên một phiên
            bản, giữ lựa chọn đó trên iPhone, và khi công tắc đang bật thì cộng
            một vào số đếm trên aidr.today lúc bạn thấy chi tiết đó, thêm một
            nếu sau đó bạn mở một tin. Số đếm này không chứa mã nào và không gửi
            tới PostHog. Bộ giới hạn tốc độ của Cloudflare giữ bộ đếm một phút
            cho địa chỉ IP của bạn, chúng tôi không lưu địa chỉ này.
          </li>
        </ul>
      </PageSection>

      <PageSection title="Chia sẻ và thời gian lưu giữ">
        <p>
          Yêu cầu JSON công khai đi tới aidr.today, một Cloudflare Worker. Chúng
          tôi không chia sẻ cài đặt của tiện ích với ai. Bộ nhớ đệm cục bộ nằm
          trên thiết bị của bạn cho tới khi bạn xóa dữ liệu tiện ích hoặc gỡ cài
          đặt.
        </p>
      </PageSection>

      <PageSection title="Thay đổi">
        <p>
          Nếu cách xử lý dữ liệu thay đổi, chúng tôi cập nhật trang này, trang
          tiện ích và trang ứng dụng trên App Store trước khi phiên bản mới ra
          mắt.
        </p>
      </PageSection>

      <p>
        <Link to="/terms">Điều khoản sử dụng</Link>
        {" · "}
        <Link to="/support">Hỗ trợ</Link>
      </p>
    </ContentPage>
  );
}
