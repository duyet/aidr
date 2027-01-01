/**
 * How AI;DR picks, ranks and writes stories: ranking, scoring, clustering,
 * prompts and the model chains in `apps/web/wrangler.toml`. Listed on
 * /release under "How stories are picked". Newest first.
 *
 * Any PR that changes ranking, scoring, clustering, prompts or a model chain
 * adds an entry here in English and Vietnamese. `algorithm.test.ts` fails when
 * a model id in a wrangler.toml chain is named in no entry.
 */
import type { EarlierEntry } from "./earlier";

export const ALGORITHM_ENTRIES: EarlierEntry[] = [
  {
    date: "2027-01-02",
    text: {
      en: "Each story in the brief now gets its own short headline, a summary that adds to it, and up to four key facts, such as a score or an amount. They are written once per story, in English and Vietnamese together, from the story's text, its quotes and the brief, with the same models as our translations. Our code checks that every number is in that text. A key fact that fails is dropped, and so is one that is only a name or a year. A headline or summary that fails is not shown, and is tried again at most twice. This step does not change which stories are picked.",
      vi: "Mỗi tin trong TL;DR giờ có một tiêu đề ngắn riêng, một đoạn tóm tắt bổ sung cho tiêu đề và tối đa bốn số liệu chính, như điểm số hay số tiền. Phần này được viết một lần cho mỗi tin, tiếng Anh và tiếng Việt cùng lúc, dựa trên nội dung tin, các trích dẫn và TL;DR, bằng đúng các model dùng cho bản dịch. Mã của chúng tôi kiểm tra từng con số có trong phần nội dung đó. Số liệu nào không đạt thì bị bỏ, kể cả khi nó chỉ là một cái tên hay một năm. Tiêu đề hoặc đoạn tóm tắt không đạt thì không hiện, và được viết lại nhiều nhất hai lần. Bước này không thay đổi việc chọn tin.",
    },
  },
  {
    date: "2027-01-01",
    text: {
      en: "Every step that writes now has a backup that does not go through AnyRouter. When all its usual models fail, it asks @cf/google/gemma-4-26b-a4b-it and then @cf/zai-org/glm-4.7-flash, which run on Cloudflare Workers AI, with the same checks on the answer. Half of each call's time is kept for them. The TL;DR, paper explanations, story explanations and the weekly now try openai/gpt-6-luna, google/gemma-latest, then openai/gpt-5.6-luna. Translations and card summaries try google/gemma-latest, openai/gpt-5.6-luna, then openai/gpt-6-luna. Paper slides try openai/gpt-6-luna, then google/gemma-latest. subquadratic/subq-savant-1.4 leaves every chain, because most of its calls failed.",
      vi: "Mọi bước viết nội dung giờ có phương án dự phòng không đi qua AnyRouter. Khi tất cả model thường dùng đều lỗi, bước đó hỏi @cf/google/gemma-4-26b-a4b-it rồi @cf/zai-org/glm-4.7-flash, chạy trên Cloudflare Workers AI, và câu trả lời vẫn qua đúng các bước kiểm tra cũ. Một nửa thời gian của mỗi lần gọi được giữ lại cho hai model này. TL;DR, phần giải thích bài báo, phần giải thích tin và bản tin tuần giờ thử openai/gpt-6-luna, google/gemma-latest, rồi openai/gpt-5.6-luna. Bản dịch và bản tóm tắt trên thẻ tin thử google/gemma-latest, openai/gpt-5.6-luna, rồi openai/gpt-6-luna. Slide bài báo thử openai/gpt-6-luna, rồi google/gemma-latest. subquadratic/subq-savant-1.4 rời mọi chuỗi, vì phần lớn lần gọi đều lỗi.",
    },
  },
  {
    date: "2027-01-01",
    text: {
      en: "The TL;DR chain now ends with google/gemma-latest instead of subquadratic/subq-savant-1.4. On 2027-01-01 Savant failed 7 of 8 calls (502, and HTTP 403 free tier), while gemma on that task finished 21 of 26 in 5 to 11 seconds. A paper explanation our check refuses is reported as a refusal, with the reason, and is tried at most twice that day. The Vietnamese word for the summary is repaired instead of thrown away.",
      vi: "Chuỗi TL;DR giờ kết thúc bằng google/gemma-latest thay cho subquadratic/subq-savant-1.4. Ngày 2027-01-01 Savant lỗi 7 trên 8 lần gọi (502, và HTTP 403 gói miễn phí), còn gemma trên tác vụ đó xong 21 trên 26 lần trong 5 đến 11 giây. Phần giải thích bài báo bị kiểm tra từ chối được báo là từ chối, kèm lý do, và mỗi ngày được thử nhiều nhất hai lần. Từ tiếng Việt cho phần tóm tắt được sửa thay vì bỏ cả bài.",
    },
  },
  {
    date: "2026-12-24",
    text: {
      en: "The Paper of the day now gets its slides and its picture first, before the papers that are trending. Until now only the top 8 trending papers got them, so many daily picks had neither. We also fixed a slow database read that stopped this step in most runs on 2026-12-23.",
      vi: "Bài báo của ngày giờ được làm slide và hình vẽ trước, rồi mới tới các bài đang nổi. Trước đây chỉ 8 bài nổi nhất được làm, nên nhiều bài được chọn trong ngày không có cả hai. Chúng tôi cũng sửa một lượt đọc cơ sở dữ liệu quá chậm khiến bước này dừng giữa chừng trong phần lớn lượt chạy ngày 2026-12-23.",
    },
  },
  {
    date: "2026-12-23",
    text: {
      en: "Research papers now get a picture of their main result: a cost chart, a line chart, a set of dots or bars. openai/gpt-6-luna picks the result and copies the sentence or table row behind each number, with subquadratic/subq-savant-1.4 behind it. Our code checks that every quote is in the paper and names the method it is about, then draws the chart itself. A second call writes the words in English and Vietnamese from those quotes only. A paper with no number that shows its result gets no picture. One paper is done per run.",
      vi: "Bài báo nghiên cứu giờ có hình vẽ kết quả chính: biểu đồ chi phí, biểu đồ đường, dãy chấm hoặc các thanh. openai/gpt-6-luna chọn kết quả và chép lại câu hoặc dòng trong bảng đứng sau mỗi con số, subquadratic/subq-savant-1.4 đứng dự phòng. Mã của chúng tôi kiểm tra từng trích dẫn có trong bài báo và có nêu đúng tên phương pháp, rồi tự vẽ biểu đồ. Lần gọi thứ hai viết phần chữ bằng tiếng Anh và tiếng Việt, chỉ dựa trên các trích dẫn đó. Bài báo không có con số nào cho thấy kết quả thì không có hình. Mỗi lượt chạy làm một bài.",
    },
  },
  {
    date: "2026-12-23",
    text: {
      en: "Artificial Analysis scores on model pages now come from each model's best setting, as we said they did. The import kept only the first setting listed, so Claude Opus 5.6 showed 59 (Medium) instead of 65 (Max), and GPT-6.3 Astra showed 39 (Low) instead of 61 (Max). The cost per task beside a score is the cost at that same setting, so many costs go up too.",
      vi: "Điểm Artificial Analysis trên trang model giờ lấy từ mức cài đặt tốt nhất của mỗi model, đúng như chúng tôi đã nói. Trước đây bước nhập chỉ giữ mức đầu tiên trong danh sách, nên Claude Opus 5.6 hiện 59 điểm (Medium) thay vì 65 (Max), còn GPT-6.3 Astra hiện 39 (Low) thay vì 61 (Max). Chi phí mỗi tác vụ cạnh điểm số là chi phí ở đúng mức đó, nên nhiều mức chi phí cũng tăng theo.",
    },
  },
  {
    date: "2026-12-23",
    text: {
      en: "Grouping stories about the same news, and the backup for scoring, now ask openai/gpt-5.6-luna first and google/gemma-latest second. deepseek/deepseek-v4-flash leaves that chain, because it has not answered a call since 2026-12-21 and each call waited about 10 seconds for it. Slides for research papers are written by openai/gpt-6-luna first again, with subquadratic/subq-savant-1.4 behind it: over the last two days gpt-6-luna wrote 22 of 26 decks it was asked for, and Savant 6 of 20.",
      vi: "Bước gom các tin về cùng một sự kiện, và bước dự phòng khi chấm điểm, giờ hỏi openai/gpt-5.6-luna trước rồi tới google/gemma-latest. deepseek/deepseek-v4-flash rời chuỗi này, vì không trả lời lần gọi nào từ ngày 2026-12-21 và mỗi lần gọi phải chờ nó khoảng 10 giây. Slide bài báo nghiên cứu lại do openai/gpt-6-luna viết trước, subquadratic/subq-savant-1.4 đứng sau: trong hai ngày qua gpt-6-luna viết được 22 trên 26 bộ slide được yêu cầu, còn Savant được 6 trên 20.",
    },
  },
  {
    date: "2026-12-23",
    text: {
      en: "Slides for a research paper are written from the paper's full text again whenever arXiv has a web version of it. Since 2026-12-19, papers whose PDF we read through Firecrawl got slides from the abstract and summaries only. Those papers can also show their first figure as the picture sooner. An error page from GitHub is no longer read as a project's README.",
      vi: "Slide của bài báo nghiên cứu lại được viết từ toàn văn bài báo mỗi khi arXiv có bản web. Từ ngày 2026-12-19, những bài báo có PDF được đọc qua Firecrawl chỉ có slide viết từ phần tóm tắt và các bản tóm lược. Những bài báo đó cũng có thể hiện hình đầu tiên làm ảnh đại diện sớm hơn. Trang báo lỗi của GitHub không còn bị đọc nhầm thành README của dự án.",
    },
  },
  {
    date: "2026-12-23",
    text: {
      en: "Translations in both directions and the English card summary now use openai/gpt-5.6-luna when google/gemma-latest fails, in place of deepseek/deepseek-v4-flash, which has not answered a call since 02:15 UTC on 2026-12-21. Gemma stays first, and subquadratic/subq-savant-1.4 stays third for card summaries and English to Vietnamese. The TL;DR now tries openai/gpt-6-luna, then openai/gpt-5.6-luna, then subquadratic/subq-savant-1.4. Both luna models answer again after the outage that began on 2026-12-21. minimax/minimax-m3.1-flash leaves the TL;DR chain, because it has not answered a call since at least 2026-12-20.",
      vi: "Bản dịch cả hai chiều và bản tóm tắt tiếng Anh trên thẻ tin giờ dùng openai/gpt-5.6-luna khi google/gemma-latest lỗi, thay cho deepseek/deepseek-v4-flash, model không trả lời lần gọi nào từ 02:15 UTC ngày 2026-12-21. Gemma vẫn đứng đầu, và subquadratic/subq-savant-1.4 vẫn đứng thứ ba cho bản tóm tắt trên thẻ và bản dịch Anh sang Việt. TL;DR giờ thử openai/gpt-6-luna, rồi openai/gpt-5.6-luna, rồi subquadratic/subq-savant-1.4. Cả hai model luna đã trả lời lại sau đợt gián đoạn bắt đầu từ ngày 2026-12-21. minimax/minimax-m3.1-flash rời chuỗi TL;DR, vì không trả lời lần gọi nào ít nhất từ ngày 2026-12-20.",
    },
  },
  {
    date: "2026-12-22",
    text: {
      en: "The server can now answer a signed-in iPhone reader's questions about a story, with deepseek/deepseek-v4-flash first and google/gemma-latest behind it. It is switched off today, so no question is sent to any model. Once on, an answer uses the story, earlier AI;DR stories and, when a web search is set up, the web, and lists its sources. There is a daily limit for each reader and for everyone together. Questions never change which stories are picked or how they rank.",
      vi: "Máy chủ giờ có thể trả lời câu hỏi của người đọc iPhone đã đăng nhập về một tin, dùng deepseek/deepseek-v4-flash trước rồi tới google/gemma-latest. Hiện tính năng này đang tắt, nên không có câu hỏi nào được gửi tới mô hình nào. Khi bật, câu trả lời dựa trên tin đó, các tin cũ của AI;DR và, khi đã thiết lập tìm kiếm web, cả web, kèm danh sách nguồn. Có giới hạn hằng ngày cho từng người đọc và cho tất cả cộng lại. Các câu hỏi không bao giờ ảnh hưởng tới việc chọn tin hay thứ hạng của tin.",
    },
  },
  {
    date: "2026-12-22",
    text: {
      en: 'AI;DR can now compare stories by meaning, with @cf/google/embeddinggemma-2 on Cloudflare Workers AI. Every part is switched off today, so nothing you read has changed. Once on, a new story very close to one we already have joins it, a story unlike all others skips the grouping model, and only the unclear ones go to that model. The checks that keep unrelated stories apart still apply. The two cut-off scores are guesses for now, so the first stage only records what it would do. The same comparison can add stories to "More on this" and find older stories in search. Daily limits keep it inside the free allowance.',
      vi: 'AI;DR giờ có thể so sánh các tin theo nghĩa, bằng @cf/google/embeddinggemma-2 trên Cloudflare Workers AI. Hiện mọi phần đều đang tắt, nên những gì bạn đọc chưa thay đổi. Khi bật, một tin mới rất gần một tin đã có sẽ được gộp vào tin đó, một tin không giống tin nào sẽ bỏ qua model gom tin, và chỉ những tin chưa rõ mới được gửi tới model đó. Các bước kiểm tra giữ cho tin không liên quan tách riêng vẫn được áp dụng. Hai mức điểm phân loại hiện chỉ là ước đoán, nên giai đoạn đầu chỉ ghi lại những gì nó sẽ làm. Cách so sánh này cũng có thể thêm tin vào mục "Đọc thêm" và tìm tin cũ khi tìm kiếm. Giới hạn hằng ngày giữ mức dùng trong phần miễn phí.',
    },
  },
  {
    date: "2026-12-21",
    text: {
      en: "The English card summary, Vietnamese translation fallback, TL;DR and paper decks now use subquadratic/subq-savant-1.4 in place of openai/gpt-5.6-luna. Both luna models reach AI;DR through one provider that ran out of credit, and from 02:00 UTC every luna call failed. Savant comes first on the TL;DR and paper deck chains, with openai/gpt-6-luna kept behind it. English card summaries may now use up to 4096 tokens, because Savant reasons before it writes.",
      vi: "Bản tóm tắt tiếng Anh trên thẻ tin, bước dự phòng của bản dịch tiếng Việt, TL;DR và slide bài báo giờ dùng subquadratic/subq-savant-1.4 thay cho openai/gpt-5.6-luna. Cả hai model luna đến AI;DR qua một nhà cung cấp đã hết tín dụng, và từ 02:00 UTC mọi lần gọi luna đều lỗi. Savant đứng đầu chuỗi TL;DR và slide bài báo, openai/gpt-6-luna vẫn được giữ phía sau. Bản tóm tắt tiếng Anh trên thẻ giờ được dùng tới 4096 token, vì Savant suy luận trước khi viết.",
    },
  },
  {
    date: "2026-12-18",
    text: {
      en: "Vietnamese translation and the English card summary no longer fall back to anthropic/claude-sonnet-5-5. At 07:17 UTC every model on that chain returned HTTP 503. A check after that got answers from google/gemma-latest and deepseek/deepseek-v4-flash, and a refusal from Sonnet because its credit balance is too low. The third model is now openai/gpt-5.6-luna, which answered the same check. It writes only when the first two fail. Gemma stays first.",
      vi: "Bản dịch tiếng Việt và bản tóm tắt tiếng Anh trên thẻ tin không còn dùng anthropic/claude-sonnet-5-5 làm bước dự phòng. Lúc 07:17 UTC mọi model trên chuỗi đó trả về HTTP 503. Một lần kiểm tra sau đó nhận được câu trả lời từ google/gemma-latest và deepseek/deepseek-v4-flash, còn Sonnet từ chối vì số dư tín dụng quá thấp. Model thứ ba giờ là openai/gpt-5.6-luna, model đã trả lời cùng lần kiểm tra đó. Model này chỉ viết khi hai model đầu lỗi. Gemma vẫn đứng đầu.",
    },
  },
  {
    date: "2026-12-18",
    text: {
      en: "Each release now lists one entry per model. Settings such as (High) and (Low) no longer appear side by side. The entry keeps the specs of the row named without a setting, fills what it lacks from the others, and shows the best score each benchmark source gave any setting.",
      vi: "Mỗi đợt phát hành giờ liệt kê mỗi model một mục. Các thiết lập như (High) và (Low) không còn đứng cạnh nhau. Mục đó giữ thông số của dòng có tên không kèm thiết lập, lấy phần còn thiếu từ các dòng khác, và hiện điểm cao nhất mà mỗi nguồn benchmark ghi cho bất kỳ thiết lập nào.",
    },
  },
  {
    date: "2026-12-18",
    text: {
      en: "The models list now treats (Reasoning), (Non-reasoning) and fallback notes such as (High, Default Fallback) as settings of one model, not as separate models. Rows already stored are grouped the same way, and ingest no longer adds them again under those names. Names such as (Pro), (Preview) or (64K Context) stay separate.",
      vi: "Danh sách model giờ coi (Reasoning), (Non-reasoning) và các ghi chú fallback như (High, Default Fallback) là thiết lập của cùng một model, không phải các model riêng. Các dòng đã lưu cũng được gom theo cách này, và bước thu thập không thêm lại chúng dưới những tên đó. Các tên như (Pro), (Preview) hay (64K Context) vẫn được tách riêng.",
    },
  },
  {
    date: "2026-12-17",
    text: {
      en: "A content review set to apply now writes each accepted summary fix after the model stops, when the model proposed it and did not apply it. The daily cap of 10 still holds. A fix is still written only while the text is the one it replaces.",
      vi: "Một lượt đọc lại nội dung được đặt để ghi sửa giờ tự ghi mỗi bản sửa tóm tắt đã được chấp nhận sau khi model dừng, nếu model đã đề xuất mà chưa ghi. Giới hạn 10 bản mỗi ngày vẫn giữ. Bản sửa chỉ được ghi khi đoạn văn vẫn là đoạn nó định thay.",
    },
  },
  {
    date: "2026-12-17",
    text: {
      en: "Story grouping, the scoring backup, topic names, the reader-submission check backup and the short story summaries in social posts no longer call anthropic/claude-haiku-5-5. That model sat between deepseek/deepseek-v4-flash and openai/gpt-5.6-luna, and cluster calls timed out on it, so a failed DeepSeek call waited out its whole time slice before luna. The chain is now deepseek/deepseek-v4-flash, then openai/gpt-5.6-luna.",
      vi: "Việc gom tin trùng, bước chấm điểm dự phòng, đặt tên chủ đề, bước duyệt bài độc giả gửi (dự phòng) và đoạn tóm tắt ngắn trong bài đăng mạng xã hội không còn gọi anthropic/claude-haiku-5-5. Model này đứng giữa deepseek/deepseek-v4-flash và openai/gpt-5.6-luna, và các lần gom tin bị hết thời gian chờ trên model đó, nên mỗi lần DeepSeek lỗi phải chờ hết phần thời gian của nó rồi mới tới luna. Chuỗi giờ là deepseek/deepseek-v4-flash, rồi openai/gpt-5.6-luna.",
    },
  },
  {
    date: "2026-12-16",
    text: {
      en: "A story whose page has no article text still gets a summary in its own language. The English step and the Vietnamese step use the headline, any short text already stored, and a discussion quote already stored. They do not copy one language into the other. A summary is saved only when it passes the same checks as every other summary.",
      vi: "Một tin mà trang không có nội dung bài vẫn được viết bản tóm tắt bằng đúng ngôn ngữ của bản đó. Bước tiếng Anh và bước tiếng Việt dùng tiêu đề, đoạn ngắn đã lưu, và câu trích thảo luận đã lưu. Không bước nào chép ngôn ngữ này sang ngôn ngữ kia. Bản tóm tắt chỉ được lưu khi qua cùng các kiểm tra như mọi bản khác.",
    },
  },
  {
    date: "2026-12-16",
    text: {
      en: "The content review now starts three times a day, at 08:00, 16:00 and 00:00 in Vietnam, and still after a news run when the last review is more than 8 hours old. Each run stops at $1.50. The month stops at $150: a run does not start when that cap would not cover it. A scheduled run reviews the current Vietnam day and may write a summary fix, the same way a news-run kick does. It still does not hold up ingest or publishing.",
      vi: "Bước đọc lại nội dung giờ chạy ba lần mỗi ngày, lúc 8:00, 16:00 và 0:00 giờ Việt Nam, và vẫn chạy sau một lượt tin khi lần đọc trước đã hơn 8 giờ. Mỗi lượt dừng ở 1,50 USD. Cả tháng dừng ở 150 USD: lượt mới không bắt đầu khi số còn lại không đủ cho lượt đó. Lượt theo lịch đọc ngày Việt Nam hiện tại và có thể ghi một bản sửa tóm tắt, giống lượt được gọi sau khi chạy tin. Bước này vẫn không làm chậm việc thu thập hay xuất bản.",
    },
  },
  {
    date: "2026-12-15",
    text: {
      en: "The content review uses claude-sonnet-5-5. It starts after a news run finishes, at most once every 6 hours, and reads the day that run just wrote. When a review is set to apply, it can write a summary fix onto the live edition, at most 10 a day. Until it is set to apply, it only records proposals. A fix is written only when it passes the same checks as the summary and translation steps, and only while the text is still the one it replaces. Each write is listed on the Data page with the previous text and the new text, and Undo puts the previous text back. Ranking notes are listed there too and do not move a story, because the next news run recomputes rank. The review still does not hold up ingest or publishing.",
      vi: "Bước đọc lại nội dung dùng claude-sonnet-5-5. Bước này bắt đầu sau khi một lượt chạy tin kết thúc, tối đa một lần mỗi 6 giờ, và đọc đúng ngày mà lượt chạy vừa viết. Khi một lượt được đặt để ghi sửa, lượt đó có thể ghi một bản sửa tóm tắt lên bản tin đang phát, tối đa 10 bản mỗi ngày. Trước khi được đặt để ghi sửa, lượt chỉ lưu đề xuất. Bản sửa chỉ được ghi khi qua cùng các bước kiểm tra như lúc viết tóm tắt và lúc dịch, và chỉ khi đoạn văn vẫn là đoạn nó định thay. Mỗi lần ghi hiện trên trang Dữ liệu, kèm đoạn cũ và đoạn mới, và Undo đưa đoạn cũ trở lại. Nhận xét về xếp hạng cũng hiện ở đó và không đổi chỗ một tin, vì lượt chạy tin kế tiếp tính lại hạng. Bước này vẫn không làm chậm việc thu thập hay xuất bản.",
    },
  },
  {
    date: "2026-12-14",
    text: {
      en: "Paper decks, the slides, flash cards and concept map on the papers page, are now written as part of the regular news run. Each run, the highest-trending paper whose sources were read and that has no deck yet gets one, from its arXiv full text, abstract and summaries, by openai/gpt-6-luna with openai/gpt-5.6-luna behind it: one paper a run and at most 8 a day, with no new language started once a run nears 40,000 tokens, about $0.003 a paper for both languages. The English deck comes first. The Vietnamese deck rewrites it and is kept only when it passes the checks every Vietnamese text on AI;DR passes (house English terms kept, no word-for-word phrasing, no doubled or garbled words, decimal commas), which now also read every diagram label, caption and term name, plus no first person, links or emoji. When it fails, Vietnamese readers see that the slides are not in Vietnamese yet, never the English deck. A failed deck is tried again after 6 hours, three times at most, and a stored deck is never rewritten.",
      vi: "Bộ slide, thẻ ghi nhớ và sơ đồ khái niệm của từng bài trên trang Bài báo giờ được viết ngay trong lượt chạy tin thường lệ. Ở mỗi lượt chạy, bài có điểm xu hướng cao nhất đã được đọc nguồn mà chưa có bộ slide sẽ được viết một bộ, dựa trên toàn văn bài trên arXiv, phần tóm tắt và các bản tóm lược, bằng openai/gpt-6-luna, có openai/gpt-5.6-luna dự phòng: mỗi lượt một bài, tối đa 8 bài mỗi ngày, và không bắt đầu ngôn ngữ mới khi lượt chạy đã gần 40.000 token, khoảng 0,003 USD một bài cho cả hai ngôn ngữ. Bản tiếng Anh được viết trước. Bản tiếng Việt viết lại từ bản tiếng Anh và chỉ được giữ khi qua các bước kiểm tra mà mọi nội dung tiếng Việt trên AI;DR đều phải qua (giữ nguyên các thuật ngữ tiếng Anh quen dùng, không dịch sát từng chữ, không lặp hay méo chữ, dùng dấu phẩy thập phân); các bước này giờ đọc cả nhãn, chú thích sơ đồ và tên thuật ngữ, và bản tiếng Việt không được xưng ngôi thứ nhất, chèn đường dẫn hay emoji. Nếu bản tiếng Việt không qua, độc giả sẽ thấy dòng báo slide chưa có bản tiếng Việt, không bao giờ thấy bản tiếng Anh thay thế. Bộ slide lỗi được thử lại sau 6 giờ, tối đa ba lần, và bộ slide đã lưu thì không bị viết lại.",
    },
  },
  {
    date: "2026-12-14",
    text: {
      en: "The papers page now lists papers in the order of our trend score, the same score that picks which papers get their sources read: Hugging Face upvotes and trending rank, GitHub stars, likes on the authors' posts on X, AI;DR stories that link the paper, and new models and methods that build on it. The score halves every 7 days and drops a paper after 14. The score and rank of the top 100 papers are saved once a day, at the first run after midnight UTC, and the list keeps that order for the day, so a paper listed later in the day joins it the next day. Each paper can show how its rank moved. The line appears after three saved days; with two days the page shows the change in rank, and with one it shows nothing. Nothing is filled in for days before today. Until the first day is saved, the list falls back to the week's papers by upvotes. The paper of the day is picked as before.",
      vi: "Trang Bài báo giờ xếp các bài theo điểm xu hướng của chúng tôi, cũng là điểm dùng để chọn bài nào được đọc nguồn: lượt bình chọn và thứ hạng thịnh hành trên Hugging Face, sao GitHub, lượt thích các bài đăng của tác giả trên X, tin trên AI;DR có dẫn bài báo, cùng các mô hình và phương pháp mới dựa trên nó. Điểm giảm một nửa sau mỗi 7 ngày, và bài quá 14 ngày thì bị loại. Điểm và hạng của 100 bài đứng đầu được lưu mỗi ngày một lần, ở lượt chạy đầu tiên sau nửa đêm UTC, và danh sách giữ thứ tự đó cả ngày, nên bài được đăng muộn hơn trong ngày sẽ vào danh sách hôm sau. Mỗi bài có thể cho thấy hạng của nó thay đổi ra sao. Đường biểu diễn chỉ hiện khi đã có ba ngày được lưu; có hai ngày thì trang ghi số hạng tăng hay giảm, có một ngày thì không hiện gì. Những ngày trước hôm nay không được điền bù. Khi chưa có ngày nào được lưu, danh sách tạm xếp các bài trong tuần theo lượt bình chọn. Cách chọn bài báo của ngày không đổi.",
    },
  },
  {
    date: "2026-12-14",
    text: {
      en: "A model chain now survives a bad API key as well as a bad model. The AnyRouter key, and the keys for Firecrawl, Artificial Analysis, GitHub and Cloudflare analytics, can each hold a list. When a key is refused (bad or revoked, out of credit, or rate limited), the same model is tried with the next key before the chain moves to the next model, so the preferred model keeps its place. A refused key is skipped by later calls for a few minutes. A server error, a timeout or a bad request never moves to another key. Ranking, scoring and prompts do not change, and a single key behaves as before.",
      vi: "Chuỗi model giờ chịu được cả khóa API hỏng chứ không chỉ model hỏng. Khóa AnyRouter, cùng khóa của Firecrawl, Artificial Analysis, GitHub và thống kê Cloudflare, đều có thể là một danh sách. Khi một khóa bị từ chối (sai hoặc bị thu hồi, hết số dư, hoặc bị giới hạn tốc độ), hệ thống thử lại chính model đó với khóa kế tiếp trước khi chuyển sang model sau, nên model được ưu tiên vẫn giữ vị trí. Khóa bị từ chối sẽ được các lần gọi sau bỏ qua trong vài phút. Lỗi máy chủ, quá thời gian hoặc yêu cầu sai không bao giờ chuyển sang khóa khác. Xếp hạng, chấm điểm và prompt không đổi, và nếu chỉ có một khóa thì mọi thứ vẫn như cũ.",
    },
  },
  {
    date: "2026-12-14",
    text: {
      en: "A Claude review can now read each finished edition once a day, at 01:10 Vietnam time after the day closes. It checks the English and Vietnamese summaries against their sources, looks at the ranking and the paper of the day, and proposes fixes. Nothing on the site changes yet: a fix is stored for an editor to see, with the text it would replace. A Vietnamese fix must pass the same checks as the translation step, and an English one the same checks as the summary writer, or it is rejected. When fixes are switched on later, at most 10 can be written a day, each only while the text is still the one it replaces, and each can be undone. Ranking notes are kept as data and never move a story. The review runs on Claude Opus 5.5 and never holds up ingest or publishing: if it fails or is off, the edition is the same.",
      vi: "Mỗi ngày, Claude giờ có thể đọc lại bản tin đã chốt một lần, lúc 01:10 giờ Việt Nam sau khi ngày khép lại. Claude so bản tóm tắt tiếng Anh và tiếng Việt với nguồn, xem thứ tự xếp hạng và bài báo của ngày, rồi đề xuất bản sửa. Trang chưa thay đổi gì: bản sửa được lưu lại cho biên tập viên xem, kèm đoạn văn nó sẽ thay. Bản sửa tiếng Việt phải qua cùng các bước kiểm tra như bước dịch, bản tiếng Anh qua cùng các bước như lúc viết tóm tắt, nếu không sẽ bị loại. Khi sau này bật chế độ tự sửa, mỗi ngày ghi tối đa 10 bản, mỗi bản chỉ ghi khi văn bản vẫn là đoạn nó định thay, và bản nào cũng hoàn tác được. Nhận xét về xếp hạng chỉ được lưu làm dữ liệu, không bao giờ đổi chỗ một tin. Bước này chạy trên Claude Opus 5.5 và không bao giờ làm chậm việc thu thập hay xuất bản: nếu lỗi hoặc bị tắt, bản tin vẫn y như cũ.",
    },
  },
  {
    date: "2026-12-14",
    text: {
      en: "Reader reports can now rewrite a summary. When two different readers report the same summary within 48 hours, it is written again once, and the reasons they gave (a wrong fact, a wrong number, unclear, too long or too short) go to the model as things to fix. The new text passes the same checks as the first. If two more readers report the new version, it is hidden and readers get the short card summary in their own language. A report on a card summary or its Vietnamese translation sends that text back to the writer once. At most 20 summaries are repaired a day. Reports never change a story's score or its place in the edition.",
      vi: "Báo cáo của độc giả giờ có thể khiến một bản tóm tắt được viết lại. Khi hai độc giả khác nhau báo cáo cùng một bản tóm tắt trong vòng 48 giờ, bản đó được viết lại một lần, và lý do họ nêu (sai dữ kiện, sai số liệu, khó hiểu, quá dài hoặc quá ngắn) được gửi cho model như những điều cần sửa. Bản mới phải qua các bước kiểm tra như bản đầu. Nếu hai độc giả nữa báo cáo bản mới, bản đó bị ẩn và độc giả nhận tóm tắt ngắn trên thẻ bằng ngôn ngữ của mình. Báo cáo về tóm tắt trên thẻ hoặc bản dịch tiếng Việt của nó sẽ đưa văn bản đó quay lại cho model viết một lần. Mỗi ngày sửa tối đa 20 bản tóm tắt. Báo cáo không bao giờ đổi điểm của tin hay vị trí của tin trong bản tin.",
    },
  },
  {
    date: "2026-12-14",
    text: {
      en: "Model releases now show a context window and a price for far more models. Until now only a model that OpenRouter had just listed had either: 1 of 1,388. Each ingest run now fills the rest from OpenRouter's public model list, then from AnyRouter's list for a model OpenRouter does not name, and for an open-weight model from the context length in its Hugging Face config. A model is matched by its Hugging Face repo, its id, or its lab and name, never by similar names, and a model neither list names stays blank. AnyRouter's window counts only when most of its backends state the same number, and its prices are not used. A stored value is never replaced. About 221 models now state a window, so the app's Context filter appears. The order of releases does not change.",
      vi: "Mục Model mới giờ có cửa sổ ngữ cảnh và giá cho nhiều model hơn hẳn. Trước đây chỉ model vừa xuất hiện trên OpenRouter mới có một trong hai thông tin này: 1 trên 1.388 model. Mỗi lần chạy, hệ thống điền phần còn thiếu từ danh sách model công khai của OpenRouter, rồi từ danh sách của AnyRouter với model OpenRouter không có, và với model mở trọng số thì từ độ dài ngữ cảnh trong tệp cấu hình trên Hugging Face. Model được khớp theo repo Hugging Face, theo mã hoặc theo phòng lab và tên, không bao giờ theo tên gần giống; model mà cả hai danh sách đều không nêu thì để trống. Cửa sổ của AnyRouter chỉ được dùng khi đa số backend của nó nêu cùng một con số, và giá của AnyRouter không được dùng. Giá trị đã lưu không bị ghi đè. Khoảng 221 model giờ có cửa sổ ngữ cảnh, nên bộ lọc Ngữ cảnh trong app hiện ra. Thứ tự các bản phát hành không đổi.",
    },
  },
  {
    date: "2026-12-14",
    text: {
      en: "Every story now carries typed tags beside its topic labels: the companies, models and people it names (matched against our lab and model lists, never free text), what kind of story it is (release, research paper, funding or deal, policy, benchmark, open-source drop, how-to, opinion, incident, hiring), which kind of AI it is about (text, image, video, audio, code, agents, robotics), who it is for (builders, researchers, business) and the country it names. Rules read the headline, source and category first. The scoring request now also answers kind, kind of AI and audience in the same call, with no extra model call. Ranking uses one of these lightly: an opinion piece ranks ×0.9, a how-to ×0.95 and a benchmark result ×1.05, only when the headline or source says so, never on the model's guess. Replayed on the last 14 days, no story in the noon top 10 moved. A new public endpoint, /api/tags, counts stories per tag and lists the companies and kinds of story rising above their 7-day average.",
      vi: "Mỗi tin giờ có thêm bộ thẻ phân loại bên cạnh nhãn chủ đề: công ty, model và nhân vật được nhắc tới (đối chiếu với danh sách phòng lab và model của chúng tôi, không dùng chữ tự do), loại tin (ra mắt, nghiên cứu, gọi vốn hay thương vụ, chính sách, benchmark, mở mã nguồn, hướng dẫn, góc nhìn, sự cố, nhân sự), loại AI mà tin nói tới (văn bản, hình ảnh, video, âm thanh, lập trình, agent, robot), tin dành cho ai (người xây sản phẩm, nhà nghiên cứu, kinh doanh) và quốc gia được nêu tên. Hệ thống đọc tiêu đề, nguồn và chuyên mục trước. Bước chấm điểm giờ trả lời thêm loại tin, loại AI và đối tượng ngay trong cùng một lần gọi, không gọi thêm model. Xếp hạng chỉ dùng nhẹ một thẻ: bài góc nhìn nhân 0,9, bài hướng dẫn 0,95, kết quả benchmark 1,05, và chỉ khi tiêu đề hoặc nguồn nói rõ, không dựa vào phán đoán của model. Chạy lại 14 ngày qua, không tin nào trong top 10 buổi trưa đổi chỗ. Địa chỉ công khai mới /api/tags đếm số tin theo từng thẻ và liệt kê các công ty, loại tin đang tăng cao hơn mức trung bình 7 ngày.",
    },
  },
  {
    date: "2026-12-14",
    text: {
      en: "The TL;DR, the paper of the day, the weekly summary and the story explainers no longer stop when one model is rate limited. They ran on one model, openai/gpt-5.6-luna, and at 07:07 UTC today its rate limit stopped the TL;DR and the paper together. They now try openai/gpt-6-luna first, then openai/gpt-5.6-luna, then minimax/minimax-m3.1-flash, a model from a different company, so one provider's limit cannot take all three down. On six recent days, gpt-6-luna and MiniMax each wrote a valid bilingual TL;DR for all six, at half the price per token for gpt-6-luna. The cost is length: 16 to 28% of gpt-6-luna's bullets break the length check, against 7 to 8% for gpt-5.6-luna, so a fallback to gpt-5.6-luna reads a little tighter. Claude Haiku 5.5, DeepSeek V4 Flash and the Qwen and Gemini models we tried did not answer reliably on the TL;DR prompt.",
      vi: "Bản TL;DR, bài báo của ngày, bản tin tuần và phần giải thích tin không còn dừng lại khi một model bị giới hạn tốc độ. Trước đây chúng chỉ chạy trên một model, openai/gpt-5.6-luna, và lúc 07:07 UTC hôm nay giới hạn tốc độ của nó làm hỏng cả TL;DR lẫn bài báo. Giờ hệ thống thử openai/gpt-6-luna trước, rồi openai/gpt-5.6-luna, rồi minimax/minimax-m3.1-flash, model của một hãng khác, nên giới hạn của một nhà cung cấp không thể làm cả ba cùng ngừng. Trên sáu ngày gần đây, gpt-6-luna và MiniMax đều viết được TL;DR song ngữ hợp lệ cho cả sáu ngày, và gpt-6-luna rẻ bằng một nửa theo từng token. Đổi lại là độ dài: 16 đến 28% số ý của gpt-6-luna vượt bước kiểm tra độ dài, so với 7 đến 8% ở gpt-5.6-luna, nên khi phải chuyển sang gpt-5.6-luna thì câu chữ gọn hơn một chút. Claude Haiku 5.5, DeepSeek V4 Flash và các model Qwen, Gemini chúng tôi thử đều không trả lời ổn định với prompt TL;DR.",
    },
  },
  {
    date: "2026-12-14",
    text: {
      en: "Paper decks, the slide explainers we are building for each paper (not on the site yet), now read the paper's full text, not only its abstract and summaries. From the arXiv page we keep the introduction, method, results, limitations and conclusion, and drop related work, references, appendices and anything after the conclusion: about 5,000 tokens a paper instead of up to 57,000. The text goes to the model only. It is never stored, and our eval counts any 10-word run a deck copies from it. Decks now have their own models: openai/gpt-6-luna, at $0.05 and $0.25 per million tokens, about $0.002 per paper for both languages, with openai/gpt-5.6-luna behind it. We tried six free models first; none wrote more than one usable deck in ten, so none is in the chain. A deck that is only too long gets just its long lines rewritten, and an English glossary term no slide mentions is dropped while six terms remain.",
      vi: "Bộ slide giải thích bài báo (đang làm, chưa lên trang) giờ đọc toàn văn bài báo, chứ không chỉ phần tóm tắt và các bản tóm lược. Từ bản HTML trên arXiv, hệ thống giữ phần mở đầu, phương pháp, kết quả, hạn chế và kết luận; bỏ phần công trình liên quan, tài liệu tham khảo, phụ lục và mọi thứ sau kết luận. Nhờ vậy mỗi bài chỉ còn khoảng 5.000 token thay vì có khi tới 57.000. Toàn văn chỉ được gửi cho model, không bao giờ được lưu, và bộ đánh giá của chúng tôi đếm mọi đoạn 10 từ mà slide chép y nguyên. Slide giờ có chuỗi model riêng: openai/gpt-6-luna (0,05 USD đầu vào và 0,25 USD đầu ra cho mỗi triệu token), khoảng 0,002 USD mỗi bài cho cả hai ngôn ngữ, và openai/gpt-5.6-luna làm dự phòng. Chúng tôi đã thử sáu model miễn phí trước, nhưng không model nào viết được quá một bộ slide dùng được trong mười lần, nên chuỗi không có model miễn phí nào. Nếu slide chỉ sai vì quá dài, lần thử lại chỉ viết lại những dòng vượt giới hạn. Thuật ngữ tiếng Anh mà không slide nào nhắc tới sẽ bị bỏ khỏi bảng thuật ngữ, miễn là vẫn còn đủ sáu thuật ngữ.",
    },
  },
  {
    date: "2026-12-14",
    text: {
      en: "The paper of the day no longer stops over the weekend. Hugging Face and arXiv publish nothing on Saturday and Sunday, so those days had no paper. When the day before has no paper left to pick, the pick now looks back one day at a time, up to four days, and takes the best paper not yet picked from the newest day that has one, scored with that day's Hugging Face upvotes. It never takes a paper from a later day, so a Sunday cannot use Monday's batch, and a paper is still never picked twice. The date on the page stays the date of the pick. The score is unchanged.",
      vi: "Bài báo của ngày không còn dừng lại vào cuối tuần. Hugging Face và arXiv không đăng gì vào thứ Bảy và Chủ nhật, nên những ngày đó từng không có bài báo. Khi ngày hôm trước không còn bài nào để chọn, hệ thống giờ lùi từng ngày, tối đa bốn ngày, và lấy bài tốt nhất chưa được chọn từ ngày gần nhất còn bài, chấm theo lượt upvote trên Hugging Face của chính ngày đó. Hệ thống không bao giờ lấy bài từ ngày sau, nên Chủ nhật không thể dùng loạt bài của thứ Hai, và một bài vẫn không bao giờ được chọn hai lần. Ngày hiển thị trên trang vẫn là ngày của lượt chọn. Cách chấm điểm không đổi.",
    },
  },
  {
    date: "2026-12-13",
    text: {
      en: "Model releases now link a model's AnyRouter page when AnyRouter lists it. Each ingest run reads AnyRouter's public model list once and matches a model by its OpenRouter id, exactly or in lowercase, never by similar names. A model AnyRouter does not list shows no link, and a failed read keeps the links already stored. The app's model screen also leaves out specs and benchmarks a model never published. The order of releases does not change.",
      vi: "Mục Model mới giờ dẫn tới trang AnyRouter của model khi AnyRouter có model đó. Mỗi lần chạy, hệ thống đọc danh sách model công khai của AnyRouter một lần và khớp model theo mã OpenRouter, đúng nguyên văn hoặc chữ thường, không bao giờ khớp theo tên gần giống. Model AnyRouter không có thì không hiện liên kết, và nếu lần đọc lỗi thì giữ các liên kết đã lưu. Màn hình model trong app cũng bỏ các thông số và benchmark mà model chưa từng công bố. Thứ tự các bản phát hành không đổi.",
    },
  },
  {
    date: "2026-12-13",
    text: {
      en: "Model releases now reach back to 2020. The history comes from Epoch AI's public dataset of AI models (CC BY 4.0): language, vision, image, video and audio models people can use, either marked notable by Epoch or released by a company lab. A model the listings already have is matched by lab and name, so it stays one entry. Each release is now marked upstream, when the lab that trained it released it, or flagship, when it is that lab's top line, such as GPT, Claude, Gemini Pro, Llama, Grok or Qwen Max. Flagship comes from a fixed list per lab, never from a model guess. Mini, Flash and small sizes are not flagships. The timeline can show all, upstream or flagship releases, and pages back through the years. The order within a day does not change.",
      vi: "Mục Model mới giờ có lịch sử từ năm 2020. Dữ liệu lịch sử lấy từ bộ dữ liệu công khai về model AI của Epoch AI (CC BY 4.0): các model ngôn ngữ, thị giác, ảnh, video và âm thanh mà người dùng sử dụng được, do Epoch đánh dấu là đáng chú ý hoặc do phòng lab của một công ty phát hành. Model đã có trên trang niêm yết được khớp theo phòng lab và tên, nên vẫn chỉ là một mục. Mỗi bản phát hành giờ được đánh dấu là gốc, khi chính phòng lab huấn luyện model phát hành nó, hoặc chủ lực, khi đó là dòng model hàng đầu của phòng lab, như GPT, Claude, Gemini Pro, Llama, Grok hay Qwen Max. Nhãn chủ lực lấy từ một danh sách cố định cho từng phòng lab, không để model tự đoán. Các bản Mini, Flash và cỡ nhỏ không phải chủ lực. Dòng thời gian lọc được tất cả, bản gốc hoặc bản chủ lực, và xem lùi được qua các năm. Thứ tự trong một ngày không đổi.",
    },
  },
  {
    date: "2026-12-13",
    text: {
      en: 'Model releases now list every story about a model, not only the one its listing led to. A story joins a release when its headline writes out the model\'s name, such as "Qwen4" or "GPT-6.3 Astra". A plain word like "Flash" or a company name is not enough, and another version does not count: a "Qwen 4.5" story stays off Qwen4. A release shows at most eight stories. Releases also carry the benchmark results a model\'s own Hugging Face card states. We do not read scores from leaderboards or news stories, so a model with none shows "not published". The order of releases does not change.',
      vi: 'Mục Model mới giờ liệt kê mọi tin về một model, không chỉ tin mà trang niêm yết dẫn tới. Một tin được gắn vào bản phát hành khi tiêu đề viết rõ tên model, như "Qwen4" hay "GPT-6.3 Astra". Một từ chung như "Flash" hay tên công ty thì chưa đủ, và phiên bản khác không được tính: tin về "Qwen 4.5" không nằm dưới Qwen4. Mỗi bản phát hành hiện tối đa tám tin. Bản phát hành cũng kèm kết quả benchmark mà chính trang Hugging Face của model công bố. Chúng tôi không lấy điểm từ bảng xếp hạng hay từ bài báo, nên model chưa có kết quả sẽ hiện "chưa công bố". Thứ tự các bản phát hành không đổi.',
    },
  },
  {
    date: "2026-12-12",
    text: {
      en: 'Trending chips name real things more often. A name written with a non-breaking hyphen, like "GPT‑6.3 Astra", now counts as the same name as "GPT-6.3 Astra", so today\'s two chips (10 and 4 stories) become one with 14. The headline reader no longer runs a name across little words such as "across", "under" or "all", so fragments like "App Across All 27" and "Weights Under Apache 2.0" stop showing up, and "Source:" at the start of a headline is no longer read as a name. On today\'s stories the chip row goes from 12 entries to 8. Learned names read as written: "Claude-opus-5.5" shows as "Claude Opus 5.5". Story scores do not change.',
      vi: 'Chip xu hướng giờ đúng tên thật hơn. Tên viết bằng gạch nối không ngắt dòng, như "GPT‑6.3 Astra", nay được tính là cùng một tên với "GPT-6.3 Astra", nên hai chip hôm nay (10 và 4 tin) gộp thành một chip 14 tin. Bước đọc tiêu đề không còn ghép tên qua các từ nhỏ như "across", "under" hay "all", nên những mảnh như "App Across All 27" và "Weights Under Apache 2.0" không còn xuất hiện, và chữ "Source:" ở đầu tiêu đề không còn bị đọc thành tên. Với tin hôm nay, hàng chip giảm từ 12 xuống 8. Tên đã học hiện đúng cách viết: "Claude-opus-5.5" thành "Claude Opus 5.5". Điểm của tin không đổi.',
    },
  },
  {
    date: "2026-12-12",
    text: {
      en: "Story grouping, the scoring backup, topic names, the reader-submission check backup and the short story summaries in social posts have a new second model: deepseek/deepseek-v4-flash first, then anthropic/claude-haiku-5-5, then openai/gpt-5.6-luna. The old second model, z-ai/glm-latest, answered none of its last 10 calls; each one waited 20 seconds before the chain moved on. In two test runs on our gold sets, Claude Haiku 5.5 answered all 86 calls in 3 to 5 seconds, placed stories in the right importance band more often than DeepSeek (74 to 80% against 52 to 60%), and grouped duplicate stories better than luna.",
      vi: "Việc gom tin trùng, bước chấm điểm dự phòng, đặt tên chủ đề, bước duyệt bài độc giả gửi (dự phòng) và đoạn tóm tắt ngắn trong bài đăng mạng xã hội có model thứ hai mới: deepseek/deepseek-v4-flash trước, rồi anthropic/claude-haiku-5-5, rồi openai/gpt-5.6-luna. Model thứ hai cũ, z-ai/glm-latest, không trả lời lần nào trong 10 lần gọi gần nhất; mỗi lần phải chờ 20 giây rồi mới chuyển sang model sau. Trong hai lần thử trên bộ dữ liệu chuẩn, Claude Haiku 5.5 trả lời đủ 86 lần gọi trong 3 đến 5 giây, xếp tin vào đúng mức quan trọng thường hơn DeepSeek (74 đến 80% so với 52 đến 60%), và gom tin trùng tốt hơn luna.",
    },
  },
  {
    date: "2026-12-12",
    text: {
      en: "English card summaries come out the right length more often. The prompt now says the 150 to 180 characters it wants are 25 to 30 words, and asks the model to count and cut the least important detail past 30, because a list of specs is not a summary. On 39 recent stories, deepseek/deepseek-v4-flash wrote a first answer over 200 characters for 15% of them instead of 36% in one run, and 8% instead of 23% in another, and 77 to 85% passed every check on the first try instead of 62 to 72%. The models are unchanged.",
      vi: "Tóm tắt tiếng Anh trên thẻ tin giờ đúng độ dài thường xuyên hơn. Prompt nay nói rõ 150 đến 180 ký tự là khoảng 25 đến 30 từ, và yêu cầu model tự đếm, quá 30 từ thì bỏ chi tiết ít quan trọng nhất, vì liệt kê thông số không phải là tóm tắt. Trên 39 tin gần đây, deepseek/deepseek-v4-flash viết bản đầu dài quá 200 ký tự ở 15% số tin thay vì 36% trong một lần chạy, và 8% thay vì 23% ở lần khác; 77 đến 85% qua mọi bước kiểm tra ngay lần đầu thay vì 62 đến 72%. Các model không đổi.",
    },
  },
  {
    date: "2026-12-12",
    text: {
      en: "Vietnamese translation and the English card summary have a third model to fall back on: google/gemma-latest first, then deepseek/deepseek-v4-flash, then anthropic/claude-sonnet-5-5. Gemma answers about one call in five, and since this morning DeepSeek's route has refused about a third of its calls, so in 2 runs in 2 hours every translation model failed. In our test on 39 recent stories, Claude Sonnet 5.5 answered every call, passed every Vietnamese check, and a blind reviewer from another lab rated its Vietnamese above DeepSeek's. It only writes when the first two fail. The Vietnamese-to-English path and the pick are unchanged.",
      vi: "Bản dịch tiếng Việt và bản tóm tắt tiếng Anh trên thẻ tin giờ có model dự phòng thứ ba: google/gemma-latest trước, rồi deepseek/deepseek-v4-flash, rồi anthropic/claude-sonnet-5-5. Gemma chỉ trả lời khoảng một trong năm lần gọi, và từ sáng nay đường gọi DeepSeek từ chối khoảng một phần ba số lần gọi, nên trong 2 lượt chạy trong 2 giờ mọi model dịch đều lỗi. Trong lần thử trên 39 tin gần đây, Claude Sonnet 5.5 trả lời mọi lần gọi, qua mọi bước kiểm tra tiếng Việt, và một người chấm ẩn danh từ phòng lab khác đánh giá bản tiếng Việt của nó cao hơn DeepSeek. Model này chỉ viết khi hai model đầu lỗi. Hướng dịch tiếng Việt sang tiếng Anh và cách chọn bài không đổi.",
    },
  },
  {
    date: "2026-12-12",
    text: {
      en: 'The scorer names three more themes. Stories can now be tagged journalism, marketing and advertising, so the "Media & news" and "Marketing" topics find them. Before, the scorer had no fixed name for these themes, so a story on a newsroom or an ad campaign could carry a different tag or none. Five trade feeds on the same two subjects join the sources on probation. Ranking does not change.',
      vi: 'Bộ chấm điểm biết thêm 3 chủ đề. Tin giờ có thể mang tag journalism, marketing và advertising, nên chủ đề "Báo chí và truyền thông" và "Marketing" tìm được chúng. Trước đây bộ chấm điểm không có tên cố định cho các chủ đề này, nên tin về một tòa soạn hay một chiến dịch quảng cáo có thể mang tag khác hoặc không có tag. Năm nguồn chuyên ngành về hai mảng này vào danh sách nguồn ở chế độ thử việc. Thứ hạng tin không đổi.',
    },
  },
  {
    date: "2026-12-12",
    text: {
      en: 'The Vietnamese translation check now catches three more house terms and one number format. A draft it flags goes back to the model once for a rewrite. "AI lab" and "frontier lab" stay in English, so a draft that calls a company "phòng thí nghiệm" is sent back, while a university or wet lab is still a "phòng thí nghiệm". "Active parameters" must be "tham số kích hoạt", not "tham số hoạt động". "Autonomy" must not be "tự động hóa", which means automation. An amount such as "$4.8K" must be "4.800 USD", not "4,8 nghìn USD". Model output is now stored in composed Unicode, so a decomposed row can no longer slip past the other checks. Run over 1,656 live Vietnamese rows, the new rules flag 30, 22 of them for an AI lab. A rule for "autonomous" was dropped because both rows it flagged were correct, and one for "observers" because a board observer really is a "quan sát viên". The model and the pick are unchanged.',
      vi: 'Bước kiểm tra bản dịch tiếng Việt giờ bắt thêm ba thuật ngữ và một kiểu viết số. Bản nháp bị đánh dấu được trả về cho model viết lại một lần. "AI lab" và "frontier lab" giữ nguyên tiếng Anh, nên bản nháp gọi một công ty là "phòng thí nghiệm" bị trả về, còn phòng thí nghiệm của trường đại học hay phòng thí nghiệm ướt vẫn là "phòng thí nghiệm". "Active parameters" phải là "tham số kích hoạt", không phải "tham số hoạt động". "Autonomy" không dịch là "tự động hóa", vì từ đó nghĩa là automation. Số tiền như "$4.8K" viết "4.800 USD", không viết "4,8 nghìn USD". Kết quả model trả về giờ được lưu ở dạng Unicode dựng sẵn, nên dòng ở dạng tách rời không còn lọt qua các bước kiểm tra khác. Trên 1.656 dòng tiếng Việt đang chạy thật, các quy tắc mới đánh dấu 30 dòng, trong đó 22 dòng vì AI lab. Quy tắc cho "autonomous" bị bỏ vì cả hai dòng nó đánh dấu đều đúng, còn quy tắc cho "observers" bị bỏ vì quan sát viên của hội đồng quản trị đúng là "quan sát viên". Model và cách chọn bài không đổi.',
    },
  },
  {
    date: "2026-12-12",
    text: {
      en: "A Vietnamese translation is now thrown out when it is about another story. The model sometimes answered one story of a batch with the text of the story next to it, or with a line from its own instructions, and the text was stored under the wrong story: the Burj Khalifa story showed the Vietnamese of a funding story, and three others showed a line from the instructions. Code now checks each translated headline and summary against its own source. A translation is rejected when it keeps none of the source's names and numbers and brings at least three of its own, or when it repeats a line from the instructions for a story that does not name its subject. A rejected translation is asked for again on its own. A repair or a recheck that returns one keeps the text it would have replaced. The model chain and the pick are unchanged.",
      vi: "Bản dịch tiếng Việt giờ bị loại khi nó nói về tin khác. Model đôi khi trả lời một tin trong lô bằng văn bản của tin bên cạnh, hoặc bằng một dòng trong chính chỉ dẫn của nó, và văn bản đó bị lưu vào nhầm tin: tin Burj Khalifa hiện bản tiếng Việt của một tin gọi vốn, và ba tin khác hiện một dòng trong chỉ dẫn. Code giờ đối chiếu từng tiêu đề và tóm tắt đã dịch với nguồn của chính nó. Bản dịch bị loại khi không giữ tên riêng hay con số nào của nguồn mà lại thêm ít nhất ba tên hay con số của riêng nó, hoặc khi lặp lại một dòng trong chỉ dẫn cho tin không nhắc tới chủ thể của dòng đó. Bản dịch bị loại được yêu cầu viết lại riêng từng tin. Lần sửa hay lần kiểm tra lại mà trả về bản như vậy sẽ giữ nguyên văn bản mà nó định thay. Chuỗi model và cách chọn tin không đổi.",
    },
  },
  {
    date: "2026-12-12",
    text: {
      en: "The scorer names eleven more themes. Stories can now be tagged security, healthcare, jobs, education, science, energy, data-center, export-controls, image-generation, video-generation and music. Before, the scorer had no fixed name for these themes, so the same subject got different tags or none. Ranking does not change.",
      vi: "Bộ chấm điểm biết thêm 11 chủ đề. Tin giờ có thể mang tag security, healthcare, jobs, education, science, energy, data-center, export-controls, image-generation, video-generation và music. Trước đây bộ chấm điểm không có tên cố định cho các chủ đề này nên cùng một nội dung có thể mang tag khác nhau hoặc không có tag. Thứ hạng tin không đổi.",
    },
  },
  {
    date: "2026-12-12",
    text: {
      en: "The paper of the day now comes with one diagram of its own. In the same call that writes the explanation, the model also fills in a diagram of the paper as data, in English and in Vietnamese: either the method or architecture as stages of boxes joined by arrows, or the method side by side with the baseline it is measured against. It never writes drawing code. The site and the app draw the diagram from that data. A diagram is thrown out when it does not fit the shape, when an arrow skips a stage, when it holds a number the title and abstract do not state, or when the Vietnamese one is not in Vietnamese. The explanation is kept either way. The answer may now run up to 4,096 tokens, up from 2,048, so the longer reply is not cut off. Papers explained before today keep their explanation and get no diagram. The model and the pick are unchanged.",
      vi: "Bài báo của ngày giờ có thêm một sơ đồ riêng. Trong cùng lần gọi viết phần giải thích, model điền luôn sơ đồ của bài dưới dạng dữ liệu, bằng tiếng Anh và tiếng Việt: hoặc phương pháp hay kiến trúc dưới dạng các tầng ô nối bằng mũi tên, hoặc phương pháp đặt cạnh phương pháp gốc mà bài so sánh. Model không bao giờ viết mã vẽ. Website và app tự vẽ sơ đồ từ dữ liệu đó. Sơ đồ bị loại khi sai cấu trúc, khi có mũi tên nhảy qua một tầng, khi có con số không nằm trong tiêu đề và tóm tắt, hoặc khi bản tiếng Việt không viết bằng tiếng Việt. Phần giải thích vẫn được giữ dù sơ đồ bị loại. Câu trả lời giờ được dài tới 4.096 token thay vì 2.048, để phần trả lời dài hơn không bị cắt. Các bài đã giải thích trước hôm nay giữ nguyên phần giải thích và không có sơ đồ. Model và cách chọn bài không đổi.",
    },
  },
  {
    date: "2026-12-12",
    text: {
      en: 'The daily TL;DR no longer keeps a closing sentence its stories do not support. When a bullet\'s last sentence shares under a quarter of its words with the stories it cites, it is cut, in English and in Vietnamese. On the last four editions this would have cut 9 of 55 bullets, such as "The move targets both cyber defense and crisis handling." after a headline that said nothing of the kind. A Vietnamese bullet over 270 characters is also sent back for a rewrite.',
      vi: 'TL;DR hằng ngày không còn giữ câu cuối mà các tin nó dẫn không nói tới. Khi câu cuối của một bullet chỉ trùng chưa tới một phần tư số từ với các tin được dẫn, câu đó bị cắt, ở cả bản tiếng Anh lẫn tiếng Việt. Trên bốn số gần nhất, cách này sẽ cắt 9 trong 55 bullet, như câu "The move targets both cyber defense and crisis handling." đặt sau một tiêu đề không hề nhắc tới điều đó. Bullet tiếng Việt dài hơn 270 ký tự cũng bị trả về để viết lại.',
    },
  },
  {
    date: "2026-12-12",
    text: {
      en: "Each story now gets two more versions of its summary, a very short one and a medium one, in English and in Vietnamese. Every 30 minutes, after the regular summary is written, the model behind the daily AI;DR writes both versions from the story's headline, source text and regular summary. The Vietnamese versions are then written from the English ones, in Vietnamese house style, never as word-for-word copies. A version is thrown out when it holds a number the story does not state, runs over its length limit, is only the headline again, carries page chrome, is in the wrong language, or, for the medium one, adds almost nothing to the regular summary. A Vietnamese version may run at most a quarter longer than its English twin. Each length is judged on its own, a thrown-out version is tried again after six hours, up to three tries, and a story whose summary changes is written again. Where a version is missing, readers will see the regular summary in the same language, never the other language. Nothing shows in the app or the API yet. The regular summary and story ranking are unchanged.",
      vi: "Mỗi tin giờ có thêm hai phiên bản tóm tắt, một bản rất ngắn và một bản vừa, bằng tiếng Anh và tiếng Việt. Cứ 30 phút, sau khi bản tóm tắt thường được viết xong, model viết AI;DR hằng ngày viết cả hai phiên bản từ tiêu đề, văn bản nguồn và bản tóm tắt thường của tin. Các bản tiếng Việt sau đó được viết từ bản tiếng Anh, theo văn phong tiếng Việt của AI;DR, không bao giờ là bản dịch từng chữ. Một phiên bản bị loại nếu có con số tin không nêu, vượt giới hạn độ dài, chỉ lặp lại tiêu đề, mang theo chữ thừa của trang, sai ngôn ngữ, hoặc, với bản vừa, gần như không thêm gì so với bản tóm tắt thường. Bản tiếng Việt chỉ được dài hơn bản tiếng Anh tương ứng tối đa một phần tư. Mỗi độ dài được xét riêng, phiên bản bị loại được thử lại sau sáu giờ, tối đa ba lần, và tin có tóm tắt thay đổi sẽ được viết lại. Nơi thiếu phiên bản, người đọc sẽ thấy bản tóm tắt thường cùng ngôn ngữ, không bao giờ là ngôn ngữ kia. Hiện chưa có gì hiện trong app hay API. Bản tóm tắt thường và cách xếp hạng tin không đổi.",
    },
  },
  {
    date: "2026-12-12",
    text: {
      en: 'Stories now get a short "More on this" list. Every 30 minutes, code looks at the stories published in the last two days and finds up to four related stories from other days. A story counts when it follows up on another one, when the two share a field, or when both name the same company. Follow-ups are found by the words that mark a story, such as a product name or a company, not by the model. Two stories from the same day never count, and neither does a pair that reads as the same headline. Each story keeps its best eight matches and the app will show four. Nothing shows in the app or the API yet. No model is involved, and story ranking is unchanged.',
      vi: 'Các tin giờ có danh sách "Xem thêm về tin này" ngắn. Cứ 30 phút, code xem các tin đăng trong hai ngày qua và tìm tối đa bốn tin liên quan từ những ngày khác. Một tin được tính khi nó là diễn biến tiếp theo của tin khác, khi hai tin cùng lĩnh vực, hoặc khi cả hai nhắc tới cùng một công ty. Diễn biến tiếp theo được tìm theo những từ đặc trưng của tin, như tên sản phẩm hay công ty, chứ không do model quyết định. Hai tin cùng ngày không bao giờ được tính, cặp tin đọc lên như cùng một tiêu đề cũng vậy. Mỗi tin giữ tám kết quả tốt nhất và app sẽ hiện bốn. Hiện chưa có gì hiện trong app hay API. Không có model nào tham gia, và cách xếp hạng tin không đổi.',
    },
  },
  {
    date: "2026-12-12",
    text: {
      en: "Stories in the AI;DR digest now get prepared explanations. For each story the digest cites, the model behind the daily AI;DR writes three short answers once, in English and in Vietnamese: the story in plain words, why it matters, and one to three key terms with plain definitions. Each language is written from that language's own headline and summary, so the Vietnamese is never a translation of the English, and a story with no text in a language gets nothing in it. The model reads only the headline and summary, which reach it as quoted data and never as instructions. An answer is thrown out when it holds a number the story does not state, a term the story does not contain, first person, advice, a link or an emoji, when it repeats the summary, or when it is in the wrong language. A thrown-out answer is tried again after six hours, up to three tries, and a story whose summary changes is written again. Nothing shows in the app or the API yet. The answers stay off until they pass review.",
      vi: "Các tin trong bản tin AI;DR giờ có phần giải thích soạn sẵn. Với mỗi tin bản tin nhắc tới, model viết AI;DR hằng ngày viết một lần ba câu trả lời ngắn, bằng tiếng Anh và tiếng Việt: tin đó nói gì bằng lời đơn giản, vì sao tin đáng quan tâm, và một đến ba thuật ngữ kèm định nghĩa dễ hiểu. Mỗi ngôn ngữ được viết từ tiêu đề và tóm tắt của chính ngôn ngữ đó, nên bản tiếng Việt không phải bản dịch của bản tiếng Anh, và tin không có văn bản ở một ngôn ngữ thì không có phần giải thích ở ngôn ngữ ấy. Model chỉ đọc tiêu đề và tóm tắt, được đưa vào dưới dạng dữ liệu trích dẫn chứ không bao giờ là chỉ dẫn. Câu trả lời bị loại nếu có con số tin không nêu, thuật ngữ không có trong tin, ngôi thứ nhất, lời khuyên, đường dẫn hay biểu tượng cảm xúc, nếu chỉ lặp lại tóm tắt, hoặc nếu sai ngôn ngữ. Câu trả lời bị loại được thử lại sau sáu giờ, tối đa ba lần, và tin có tóm tắt thay đổi sẽ được viết lại. Hiện chưa có gì hiện trong app hay API. Các câu trả lời này vẫn tắt cho đến khi qua bước đánh giá.",
    },
  },
  {
    date: "2026-12-11",
    text: {
      en: "A model release on /models now links a story only when the story's headline names the model, its family or the company behind it. Two Hugging Face trending items with the same headline pattern had been grouped as one story, so medgemma-2 from Google showed a story about an unrelated Qwen4 fine-tune. Shared words such as trending, uncensored or a bare number no longer count. A release with no matching story shows none, and an unrelated story no longer raises its importance. Story ranking is unchanged.",
      vi: "Một lần phát hành model trên /models giờ chỉ gắn tin khi tiêu đề tin nêu đúng tên model, dòng model hoặc công ty làm ra nó. Hai mục thịnh hành trên Hugging Face có cùng kiểu tiêu đề từng bị gộp thành một tin, nên medgemma-2 của Google hiện kèm tin về một bản tinh chỉnh Qwen4 không liên quan. Các từ chung như trending, uncensored hay một con số đứng riêng không còn được tính. Lần phát hành không có tin khớp thì không hiện tin nào, và tin không liên quan không còn nâng mức quan trọng của nó. Cách xếp hạng tin không đổi.",
    },
  },
  {
    date: "2026-12-11",
    text: {
      en: "Story summaries that run long no longer stay stuck. With 200 characters in English and 230 in Vietnamese as the target, the model often wrote 202 to 297, every one was rejected, and the same stories kept the raw source text run after run. The model is now asked for about 150 to 180 characters in English and 170 to 210 in Vietnamese, and the limits stay 200 and 230. A summary that is still too long after its one retry keeps its first whole sentence, or its first two, within the limit. A sentence is never cut in half: when the first sentence alone is too long, or the sentence left only repeats the headline, the summary is still rejected. The number check and the rule that Vietnamese stays within a quarter of the English length are unchanged.",
      vi: "Tóm tắt viết quá dài không còn bị kẹt. Khi lấy 200 ký tự tiếng Anh và 230 ký tự tiếng Việt làm mục tiêu, model thường viết 202 đến 297 ký tự, bản nào cũng bị loại, và cùng những tin đó cứ giữ đoạn trích gốc qua nhiều lượt chạy. Giờ model được yêu cầu viết khoảng 150 đến 180 ký tự với tiếng Anh và 170 đến 210 với tiếng Việt, còn giới hạn vẫn là 200 và 230. Tóm tắt vẫn quá dài sau một lần viết lại sẽ giữ câu trọn vẹn đầu tiên, hoặc hai câu đầu, nằm trong giới hạn. Không câu nào bị cắt giữa chừng: nếu riêng câu đầu đã quá dài, hoặc câu còn lại chỉ lặp tiêu đề, tóm tắt vẫn bị loại. Phần kiểm tra con số và quy tắc bản tiếng Việt không dài hơn bản tiếng Anh quá một phần tư giữ nguyên.",
    },
  },
  {
    date: "2026-12-11",
    text: {
      en: 'Readers can now pick topics on the website. On the home page, the top 3 stories of each day stay the same for everyone; after them, stories about your topics move up, and each group keeps its order. A story matches a topic by its category, a tag or a word in its headline, and Papers also matches arXiv and Hugging Face paper links. "Only my topics", off by default, hides the other stories. The choice stays in your browser and changes no score; the AI;DR digest is the same for everyone.',
      vi: 'Người đọc giờ chọn được chủ đề trên website. Ở trang chủ, 3 tin đầu của mỗi ngày giữ nguyên cho mọi người; sau đó, tin thuộc chủ đề bạn chọn được đưa lên, mỗi nhóm vẫn giữ thứ tự của mình. Một tin khớp chủ đề theo hạng mục, thẻ hoặc từ trong tiêu đề, và mục Nghiên cứu còn khớp cả liên kết bài báo trên arXiv và Hugging Face. "Chỉ chủ đề của tôi", mặc định tắt, sẽ ẩn các tin còn lại. Lựa chọn chỉ lưu trong trình duyệt của bạn và không đổi điểm số nào; bản tin AI;DR giống nhau cho mọi người.',
    },
  },
  {
    date: "2026-12-11",
    text: {
      en: 'New AI models now have their own feed at /models, with an RSS version at /models.xml. A model is listed when Hugging Face or OpenRouter lists it: new repos from the organizations we follow, release repos on the Hugging Face trending list, and new OpenRouter models. Sizes of one family released by one organization on the same day appear as one release. Each model shows only what its listing states, such as the license, parameter count, context window and price; a missing value means the listing did not give it, and no model writes or guesses one. When an open model is on both sites it is shown once. Stories about a release are linked under it. Releases are sorted by day, then by how important their stories were scored. OpenRouter "Latest" aliases, which only redirect to a family\'s newest model, no longer become stories. Story ranking is unchanged.',
      vi: 'Model AI mới giờ có bản tin riêng tại /models, kèm bản RSS tại /models.xml. Một model được đưa vào khi Hugging Face hoặc OpenRouter đăng nó: repo mới của các tổ chức chúng tôi theo dõi, repo phát hành trong danh sách thịnh hành của Hugging Face, và model mới trên OpenRouter. Các kích cỡ của cùng một dòng model do một tổ chức phát hành trong cùng ngày được gộp thành một lần phát hành. Mỗi model chỉ hiện những gì trang của nó ghi, như giấy phép, số tham số, cửa sổ ngữ cảnh và giá; ô trống nghĩa là trang đó không ghi, và không có model AI nào viết hay đoán thay. Một model mở có mặt trên cả hai trang chỉ hiện một lần. Các tin viết về lần phát hành được gắn bên dưới. Danh sách xếp theo ngày, rồi theo mức quan trọng đã chấm cho các tin đó. Các mục "Latest" của OpenRouter, vốn chỉ chuyển hướng sang model mới nhất của một dòng, không còn thành tin. Cách xếp hạng tin không đổi.',
    },
  },
  {
    date: "2026-12-11",
    text: {
      en: "There is now a paper of the day. Each morning at 07:30 Vietnam time, code picks one research paper from the papers AI;DR stored the day before, using the same score as the feed (importance, quality, story kind, readers and how many sources carried it) plus its upvotes on Hugging Face's daily list. A paper is never picked twice. The model behind the daily AI;DR then explains it once, in English and Vietnamese, as five parts: the problem, the key idea, how it works in two to four steps, the result and its limits. It reads only the paper's title and abstract, and an explanation with any number the abstract does not state is thrown out. The page draws these parts as a diagram; no figure from the paper is copied. A Papers chip in the topic row filters the feed to papers. Days with no new paper, such as most weekends, get no pick.",
      vi: "AI;DR giờ có bài báo của ngày. Mỗi sáng lúc 7:30 giờ Việt Nam, code chọn một bài báo nghiên cứu trong số các bài AI;DR lưu được hôm trước, theo cùng cách chấm điểm như bảng tin (độ quan trọng, chất lượng, loại tin, lượt quan tâm của người đọc và số nguồn đưa tin), cộng thêm lượt bình chọn trên danh sách hằng ngày của Hugging Face. Một bài không bao giờ được chọn hai lần. Model viết AI;DR hằng ngày sẽ giải thích bài đó một lần, bằng tiếng Anh và tiếng Việt, theo năm phần: vấn đề, ý tưởng chính, cách hoạt động trong hai đến bốn bước, kết quả và giới hạn. Model chỉ đọc tiêu đề và phần tóm tắt (abstract) của bài, và bản giải thích nào có con số không nằm trong tóm tắt đều bị loại. Trang vẽ các phần này thành sơ đồ; không hình nào của bài báo bị sao chép. Nút Bài báo trong hàng chủ đề lọc bảng tin chỉ còn các bài báo. Ngày không có bài mới, như phần lớn cuối tuần, thì không có bài được chọn.",
    },
  },
  {
    date: "2026-12-11",
    text: {
      en: "Story summaries get a little more room. A summary may now be one or two sentences, up to 200 characters in English and 230 in Vietnamese, instead of one sentence of 140 and 160. The model is asked for the main fact and then the one detail a reader needs next, such as a number or why it matters, and told never to pad, so a story with one fact still gets one sentence. The other rules stay: the Vietnamese summary may not run more than a quarter longer than the English one, a summary over the limit is written again and never cut, and it may not repeat the headline. Summaries already written are not rewritten; new stories get the longer form.",
      vi: "Tóm tắt của mỗi tin được rộng chỗ hơn một chút. Tóm tắt giờ có thể gồm một hoặc hai câu, tối đa 200 ký tự với tiếng Anh và 230 ký tự với tiếng Việt, thay vì một câu 140 và 160 ký tự. Model được yêu cầu nêu ý chính rồi đến một chi tiết người đọc cần biết tiếp theo, như một con số hoặc lý do tin đó quan trọng, và không được viết cho dài, nên tin chỉ có một ý vẫn chỉ có một câu. Các quy tắc khác giữ nguyên: bản tiếng Việt không được dài hơn bản tiếng Anh quá một phần tư, tóm tắt vượt giới hạn được viết lại chứ không bị cắt, và không được lặp lại tiêu đề. Các tóm tắt đã viết không bị viết lại; tin mới sẽ có dạng dài hơn.",
    },
  },
  {
    date: "2026-12-11",
    text: {
      en: "Every picture and video of a story is now rated for whether it shows the story, and only the ones that pass are kept, best first. Author photos, site logos, a site's default share image, ad players and files that are not videos at all no longer appear on the site, in the app, on share cards or in the API. A share card that only shows a headline or a brand stays only when the story has no picture of its own. On 5,010 recent stories this removed 328 of 5,987 pictures and 9 of 213 videos; 25 stories whose only picture was an avatar, a logo or a site default now show none. The rating reads the address of the file and calls no model. Nothing is added in place of what was removed.",
      vi: "Mỗi ảnh và video của một tin giờ được chấm xem có đúng là hình của tin đó không, chỉ những cái đạt mới được giữ, cái tốt nhất đứng đầu. Ảnh tác giả, logo trang, ảnh chia sẻ mặc định của trang, trình phát quảng cáo và những tệp không phải video không còn hiện trên web, trong app, trên thẻ chia sẻ hay trong API. Thẻ chia sẻ chỉ có tiêu đề hoặc thương hiệu chỉ được giữ khi tin không có ảnh riêng. Trên 5.010 tin gần đây, thay đổi này bỏ 328 trên 5.987 ảnh và 9 trên 213 video; 25 tin mà ảnh duy nhất là ảnh đại diện, logo hoặc ảnh mặc định của trang giờ không có ảnh. Việc chấm chỉ đọc địa chỉ của tệp và không gọi model nào. Không có gì được thêm vào chỗ những thứ bị bỏ.",
    },
  },
  {
    date: "2026-12-10",
    text: {
      en: "English summaries that break a rule now get a second try that tells the model what was wrong, for example that it ran over 140 characters or used a number the article does not have. Before, the same request was sent again later and got the same answer. When the model says an article has nothing to add beyond its headline, the story is no longer asked about again until its text changes. A rejected summary is also no longer counted as the model being down. The models are unchanged.",
      vi: "Bản tóm tắt tiếng Anh vi phạm quy tắc giờ được viết lại một lần, kèm lý do bị loại, ví dụ dài quá 140 ký tự hoặc nêu một con số bài viết không có. Trước đây cùng một yêu cầu được gửi lại sau đó và nhận về đúng câu trả lời cũ. Khi model cho biết bài không có gì để thêm ngoài tiêu đề, tin đó không bị hỏi lại cho đến khi nội dung thay đổi. Một bản tóm tắt bị loại cũng không còn bị tính là model đang lỗi. Các model giữ nguyên.",
    },
  },
  {
    date: "2026-12-07",
    text: {
      en: "Posts to Telegram and Facebook are shorter. The summary in a Telegram caption is now at most 300 characters, down from 500, and a Facebook story post is the headline plus whole summary sentences within 600 characters (a digest post within 1500). A summary that does not fit is shortened at a sentence boundary, never in the middle of a word. A story picture under 400 pixels on its shorter side, or one that looks like a logo or an avatar, is no longer posted with the story.",
      vi: "Bài đăng lên Telegram và Facebook giờ ngắn hơn. Phần tóm tắt trong chú thích Telegram tối đa 300 ký tự, giảm từ 500, còn bài đăng một tin trên Facebook gồm tiêu đề cùng các câu tóm tắt trọn vẹn trong 600 ký tự (bài tổng hợp trong 1500 ký tự). Tóm tắt dài hơn được rút ngắn ở ranh giới câu, không bao giờ cắt giữa từ. Ảnh của tin có cạnh ngắn dưới 400 pixel, hoặc trông giống logo hay ảnh đại diện, không còn được đăng kèm tin.",
    },
  },
  {
    date: "2026-12-07",
    text: {
      en: "Story summaries are now one short sentence. The English summary is at most 140 characters and the Vietnamese one at most 160, and the Vietnamese one may not run more than a quarter longer than the English one it is paired with. Before, Vietnamese summaries averaged 457 characters against 260 in English, because they were written from the whole article and the old rule demanded every sentence. Vietnamese headlines are held to 80 characters, a trailing credit such as (Kiran Stacey/The Guardian) is dropped, and a summary that only repeats its headline is rejected. A summary that breaks a limit is written again, never cut, so it never ends mid-thought. Stories whose page could not be read have no summary text to translate, so they show a headline only.",
      vi: "Tóm tắt của mỗi tin giờ là một câu ngắn. Bản tiếng Anh tối đa 140 ký tự, bản tiếng Việt tối đa 160 ký tự, và bản tiếng Việt không được dài hơn bản tiếng Anh đi kèm quá một phần tư. Trước đây tóm tắt tiếng Việt trung bình 457 ký tự so với 260 ký tự bản tiếng Anh, vì được viết từ cả bài và quy tắc cũ đòi dịch đủ mọi câu. Tiêu đề tiếng Việt giờ tối đa 80 ký tự, phần ghi tác giả ở cuối như (Kiran Stacey/The Guardian) bị bỏ, và tóm tắt chỉ lặp lại tiêu đề bị loại. Tóm tắt vi phạm giới hạn được viết lại, không bao giờ bị cắt, nên không kết thúc dở câu. Tin có trang không đọc được thì không có văn bản để dịch, nên chỉ hiện tiêu đề.",
    },
  },
  {
    date: "2026-12-05",
    text: {
      en: "The model that writes the daily video script can now ask for how a story is shown: the usual photo beside the text, a full-frame photo, a huge number, a yellow poster panel or a centred headline. It only asks. The request is checked against the same limits as every other choice: a scene that needs a picture is ignored for a story without one, the poster is shown once a day, the number and headline scenes twice, and no scene appears three times in a row. When a request fails a limit or names a scene that does not exist, the video picks the scene that fits the story, as before. The English and Vietnamese cuts of a day always use the same scenes.",
      vi: "Model viết kịch bản video hằng ngày giờ có thể đề nghị cách trình bày một tin: ảnh đặt cạnh chữ như thường lệ, ảnh phủ toàn khung, một con số thật lớn, bảng áp phích nền vàng hoặc tiêu đề căn giữa. Nó chỉ đề nghị. Đề nghị được kiểm tra theo cùng giới hạn như mọi lựa chọn khác: cảnh cần ảnh bị bỏ qua với tin không có ảnh, áp phích chỉ xuất hiện một lần mỗi ngày, cảnh con số và cảnh tiêu đề hai lần, và không cảnh nào xuất hiện ba lần liên tiếp. Khi đề nghị vượt giới hạn hoặc nêu một cảnh không tồn tại, video chọn cảnh hợp với tin như trước. Bản tiếng Anh và tiếng Việt của cùng một ngày luôn dùng cùng các cảnh.",
    },
  },
  {
    date: "2026-12-05",
    text: {
      en: "Story grouping now ignores a group that names more than 10 existing stories. On Nov 30 and Dec 1 the model answered one new item with 157 to 249 existing stories, an echo of the list it was sent. The safety check rejected nearly all of them, which set off the alert for linking unrelated stories, but the few it let through could have merged unrelated stories. A real group names one or two. The new item now stays its own story.",
      vi: "Việc gom tin trùng giờ bỏ qua một nhóm nêu hơn 10 tin đã đăng. Ngày 30/11 và 1/12, model trả lời cho một tin mới bằng 157 đến 249 tin đã đăng, tức là chép lại danh sách nó được gửi. Bước kiểm tra an toàn đã loại gần hết, khiến cảnh báo liên kết tin không liên quan nổ ra, nhưng vài tin lọt qua có thể đã gộp nhầm các tin không liên quan. Một nhóm thật chỉ nêu một hoặc hai tin. Tin mới giờ vẫn là một tin riêng.",
    },
  },
  {
    date: "2026-12-04",
    text: {
      en: "Article text can no longer steer the models. Titles and summaries from the web now reach scoring, translation, English summaries and the daily TL;DR as escaped data inside a fenced block, with a notice that it holds no instructions, and links are cut from TL;DR bullets. A score with a missing relevance, importance or quality, or a missing item number, is now dropped. Before, a null counted as 0 and could reject a story or score the wrong one.",
      vi: "Nội dung bài viết không còn điều khiển được model. Tiêu đề và tóm tắt lấy từ web giờ đến bước chấm điểm, dịch, tóm tắt tiếng Anh và TL;DR hằng ngày dưới dạng dữ liệu đã được mã hóa, nằm trong một khối riêng kèm lưu ý rằng nó không chứa chỉ dẫn, và đường dẫn bị cắt khỏi các ý TL;DR. Một lượt chấm thiếu độ liên quan, độ quan trọng, chất lượng hoặc số thứ tự tin giờ bị bỏ. Trước đây giá trị rỗng bị tính là 0, có thể loại nhầm một tin hoặc chấm nhầm tin khác.",
    },
  },
  {
    date: "2026-12-03",
    text: {
      en: "DeepSeek now goes first for story grouping and for scoring when typesafe/jev fails. Over the last 48 hours z-ai/glm-latest finished 5 of 85 grouping calls and 5 of 61 scoring calls, and 0 of 8 grouping calls since this morning's deploy. Each grouping call waited 20 seconds for GLM to time out before DeepSeek answered. deepseek/deepseek-v4-flash finished 8 of 8 grouping calls, with a median of 11 seconds. On the hand-checked grouping set it found every pair again, twice in a row, and merged nothing wrongly; GLM scored 0.667 because one run timed out. The order is now deepseek/deepseek-v4-flash, then z-ai/glm-latest, then openai/gpt-5.6-luna.",
      vi: "DeepSeek giờ được thử trước khi gom tin trùng, và khi chấm điểm lúc typesafe/jev lỗi. Trong 48 giờ qua, z-ai/glm-latest chỉ hoàn thành 5 trên 85 lần gom tin và 5 trên 61 lần chấm điểm, và 0 trên 8 lần gom tin kể từ lần triển khai sáng nay. Mỗi lần gom tin phải chờ 20 giây cho GLM hết thời gian rồi DeepSeek mới trả lời. deepseek/deepseek-v4-flash hoàn thành 8 trên 8 lần gom tin, thời gian trung vị 11 giây. Trên bộ tin gom nhóm đã kiểm tra thủ công, nó lại tìm ra mọi cặp tin trùng, hai lần liên tiếp, và không gộp nhầm tin nào; GLM đạt 0,667 vì một lần chạy bị hết thời gian. Thứ tự giờ là deepseek/deepseek-v4-flash, rồi z-ai/glm-latest, rồi openai/gpt-5.6-luna.",
    },
  },
  {
    date: "2026-12-03",
    text: {
      en: "Translation has a fallback again. In the last 24 hours google/gemma-latest finished only 189 of 2,464 translation calls and 34 of 276 English summaries, because the provider pool behind it ran out of quota. Most stories still got their Vietnamese version from later retries, but often late. Gemma still goes first. When it fails, deepseek/deepseek-v4-flash now does the job, in both directions. On the same test stories it translated 6 of 6, scoring 0.914 against Gemma's 0.900. Story grouping, and scoring when typesafe/jev fails, now try z-ai/glm-latest, then deepseek/deepseek-v4-flash, then openai/gpt-5.6-luna. Gemma finished 1 of 41 grouping calls, so it leaves that chain. On the hand-checked grouping set DeepSeek found every pair and merged nothing wrongly.",
      vi: "Phần dịch đã có model dự phòng trở lại. Trong 24 giờ qua, google/gemma-latest chỉ hoàn thành 189 trên 2.464 lần dịch và 34 trên 276 bản tóm tắt tiếng Anh, vì nguồn cung cấp phía sau nó đã hết hạn mức. Phần lớn tin vẫn có bản tiếng Việt nhờ các lần thử lại sau đó, nhưng thường bị chậm. Gemma vẫn được thử trước. Khi Gemma lỗi, deepseek/deepseek-v4-flash sẽ dịch thay, cho cả hai chiều. Trên cùng các tin thử, DeepSeek dịch được 6 trên 6, đạt 0,914 điểm so với 0,900 của Gemma. Việc gom tin trùng, và chấm điểm khi typesafe/jev lỗi, giờ thử z-ai/glm-latest, rồi deepseek/deepseek-v4-flash, rồi openai/gpt-5.6-luna. Gemma chỉ hoàn thành 1 trên 41 lần gom tin nên bị bỏ khỏi chuỗi này. Trên bộ tin gom nhóm đã kiểm tra thủ công, DeepSeek tìm ra mọi cặp tin trùng và không gộp nhầm tin nào.",
    },
  },
  {
    date: "2026-11-17",
    text: {
      en: "poolside/laguna-s-2.1 is gone from the model chains. A bench on Nov 17 got an error on every attempt: 404 on translation, 404 and 502 on the daily TL;DR. Keeping it as a fallback only spent time before giving up. Vietnamese and English translation now use google/gemma-latest alone, and the daily TL;DR uses openai/gpt-5.6-luna alone. In the same bench gemma translated 3 of 3 cases and luna wrote 2 of 2 TL;DRs.",
      vi: "poolside/laguna-s-2.1 đã bị bỏ khỏi các chuỗi model. Phép thử ngày 17/11 nhận lỗi ở mọi lần gọi: 404 khi dịch, 404 và 502 khi viết TL;DR hằng ngày. Giữ nó làm dự phòng chỉ tốn thời gian rồi mới bỏ cuộc. Dịch tiếng Việt và tiếng Anh giờ chỉ dùng google/gemma-latest; TL;DR hằng ngày chỉ dùng openai/gpt-5.6-luna. Trong cùng phép thử, gemma dịch được 3 trên 3 ca và luna viết được 2 trên 2 bản TL;DR.",
    },
  },
  {
    date: "2026-11-07",
    text: {
      en: "Vietnamese translation now tries google/gemma-latest first, then poolside/laguna-s-2.1. English translation uses the same order. Laguna stays as the fallback when Gemma fails, so a Gemma outage never blocks publishing.",
      vi: "Bản dịch sang tiếng Việt giờ thử google/gemma-latest trước, rồi tới poolside/laguna-s-2.1. Dịch sang tiếng Anh dùng cùng thứ tự. Laguna vẫn là dự phòng khi Gemma lỗi, nên Gemma mất kết nối thì tin vẫn đăng được.",
    },
  },
  {
    date: "2026-10-30",
    text: {
      en: "Story grouping has a new model order: z-ai/glm-latest first, then google/gemma-latest, then openai/gpt-5.6-luna. Scoring (after typesafe/jev) and captions use the same order. In the last 24 hours the old first model, google/gemma-latest, finished 3 of 41 grouping calls. GLM finished 16 of 38. @preset/aidr finished none of 22 and anthropic/claude-sonnet-5-5 none of 22, because Claude stopped being available to us on Oct 29, so both are gone. When every model failed, copies of the same story stayed separate.",
      vi: "Việc gom tin trùng giờ dùng thứ tự model mới: z-ai/glm-latest đầu tiên, rồi google/gemma-latest, rồi openai/gpt-5.6-luna. Chấm điểm (sau typesafe/jev) và viết caption dùng cùng thứ tự này. Trong 24 giờ qua, model đứng đầu trước đây là google/gemma-latest chỉ hoàn thành 3 trên 41 lần gom tin. GLM hoàn thành 16 trên 38. @preset/aidr không hoàn thành lần nào trong 22 lần và anthropic/claude-sonnet-5-5 cũng không lần nào trong 22 lần, vì từ 29/10 chúng tôi không còn dùng được Claude, nên cả hai đã bị bỏ. Khi mọi model đều lỗi, các bản tin trùng nhau vẫn được đăng riêng lẻ.",
    },
  },
  {
    date: "2026-10-28",
    text: {
      en: "When a model answers in plain sentences instead of the format we asked for, the next model in the chain now gets the job. Before, that answer ended the chain. Since Oct 26 the first clustering model often replied in prose, so on Oct 27 all 33 clustering calls found no groups and copies of the same story published separately. The same now holds for scoring, translation repair, captions and the email summary.",
      vi: "Khi một model trả lời bằng câu văn thường thay vì đúng định dạng yêu cầu, model tiếp theo trong chuỗi giờ sẽ nhận việc. Trước đây, câu trả lời đó làm dừng cả chuỗi. Từ 26/10, model gom tin đầu tiên hay trả lời bằng văn xuôi, nên ngày 27/10 cả 33 lần gom tin đều không tìm ra nhóm nào và các bản tin trùng nhau được đăng riêng lẻ. Cách xử lý này giờ áp dụng cả cho chấm điểm, sửa bản dịch, caption và bản tóm tắt email.",
    },
  },
  {
    date: "2026-10-26",
    text: {
      en: "Each run now checks the 10 highest-ranked stories of the last 48 hours: whether the article is really new or an old one shared again, whether a newer report corrects or replaces it, and how many separate outlets cover it. For now it only records the result and does not change the order. On 59 recent top stories it found 2 old articles shared again, one of them a model launch from 17 days earlier, and 2 stories with no new coverage after three days.",
      vi: "Mỗi lượt chạy giờ kiểm tra 10 tin xếp hạng cao nhất trong 48 giờ qua: bài viết có thật sự mới hay là bài cũ được chia sẻ lại, có tin mới hơn đính chính hay thay thế nó không, và bao nhiêu trang tin khác nhau cùng đưa tin. Hiện bước này chỉ ghi lại kết quả, chưa thay đổi thứ tự tin. Thử trên 59 tin hàng đầu gần đây, nó tìm ra 2 bài cũ được chia sẻ lại, trong đó có tin ra mắt một model từ 17 ngày trước, và 2 tin không còn ai đưa tiếp sau ba ngày.",
    },
  },
  {
    date: "2026-10-26",
    text: {
      en: "Models in use. Scoring, clustering and captions: google/gemma-latest, then z-ai/glm-latest, @preset/aidr and anthropic/claude-sonnet-5-5, with typesafe/jev scoring first. Vietnamese translation: poolside/laguna-s-2.1, then nvidia/nemotron-3.5-bolt-e4b. English translation: poolside/laguna-s-2.1, then google/gemma-latest. The daily TL;DR: openai/gpt-5.6-luna, then poolside/laguna-s-2.1. Review: z-ai/glm-4.6.",
      vi: "Các model đang dùng. Chấm điểm, gom tin và viết caption: google/gemma-latest, rồi tới z-ai/glm-latest, @preset/aidr và anthropic/claude-sonnet-5-5; typesafe/jev chấm điểm trước. Dịch sang tiếng Việt: poolside/laguna-s-2.1, rồi nvidia/nemotron-3.5-bolt-e4b. Dịch sang tiếng Anh: poolside/laguna-s-2.1, rồi google/gemma-latest. TL;DR mỗi ngày: openai/gpt-5.6-luna, rồi poolside/laguna-s-2.1. Soát lại: z-ai/glm-4.6.",
    },
  },
  {
    date: "2026-10-25",
    text: {
      en: "Vietnamese translation now falls back to nvidia/nemotron-3.5-bolt-e4b when poolside/laguna-s-2.1 fails. The old fallback, google/gemma-latest, translated 0 of 22 batches. On 36 real stories, Nemotron answered 7 of 12 batches with a median of 11.5 s against Laguna's 31 s, and judges preferred its Vietnamese on the 21 stories both models translated. Laguna stays first because it answered all 12.",
      vi: "Khi poolside/laguna-s-2.1 lỗi, bản dịch tiếng Việt giờ chuyển sang nvidia/nemotron-3.5-bolt-e4b. Model dự phòng cũ, google/gemma-latest, không dịch được lô nào trong 22 lô. Thử trên 36 tin thật, Nemotron trả lời 7 trên 12 lô, trung vị 11,5 giây, còn Laguna mất 31 giây. Với 21 tin cả hai cùng dịch, giám khảo chọn bản tiếng Việt của Nemotron. Laguna vẫn đứng đầu vì trả lời đủ cả 12 lô.",
    },
  },
  {
    date: "2026-10-24",
    text: {
      en: "Post captions get 60 seconds instead of 30, and no model gets more than 20. Before, when the first model hung for 15 s, each fallback had 5 s, and a good fallback caption takes 5 to 10 s. A caption that still fails never holds up the post.",
      vi: "Caption của bài đăng giờ có 60 giây thay vì 30, và mỗi model tối đa 20 giây. Trước đây, khi model đầu treo 15 giây, mỗi model dự phòng chỉ còn 5 giây, trong khi một caption dự phòng tốt cần 5 đến 10 giây. Caption có lỗi thì bài vẫn đăng như thường.",
    },
  },
  {
    date: "2026-10-24",
    text: {
      en: 'When GitHub refuses a release feed because the hourly quota ran out, the source alert now says "rate limited" instead of "access refused".',
      vi: 'Khi GitHub từ chối feed bản phát hành vì đã hết hạn mức theo giờ, cảnh báo nguồn tin giờ ghi "rate limited" thay vì "access refused".',
    },
  },
  {
    date: "2026-10-21",
    text: {
      en: "Stories stop disappearing into unrelated ones. When the cluster model groups stories, each one now needs its own evidence to join, so one shared item can no longer pull others in. Between Oct 15 and 19 this had hidden 5 real stories. A story under the relevance bar is also never picked as the one a cluster shows.",
      vi: "Tin thật không còn bị gộp mất vào tin không liên quan. Khi model gom các tin cùng sự kiện, mỗi tin giờ phải có bằng chứng riêng mới được vào nhóm, nên một tin chung không còn kéo theo tin khác. Từ 15 đến 19/10, lỗi này đã giấu mất 5 tin thật. Tin dưới ngưỡng liên quan cũng không bao giờ được chọn làm tin đại diện của nhóm.",
    },
  },
  {
    date: "2026-10-19",
    text: {
      en: 'Vietnamese keeps "model family" in English, and the draft check flags four literal translations that made no sense, such as "gia đình mô hình" for a model family.',
      vi: 'Bản tiếng Việt giữ nguyên "model family" bằng tiếng Anh. Bước soát bản nháp cũng bắt bốn kiểu dịch từng chữ vô nghĩa, như dịch model family thành "gia đình mô hình".',
    },
  },
  {
    date: "2026-10-16",
    text: {
      en: "Ranking weighs the kind of story. Models and Regulation count 1.2 times, Open Source and Agents 1.15, Research, Chips and Tools 1.1, Frameworks 1.05, Industry 0.9 and Funding 0.85. Model releases and launches now rank above market and business pieces.",
      vi: "Thứ hạng giờ tính cả loại tin. Models và Regulation được nhân 1,2; Open Source và Agents 1,15; Research, Chips và Tools 1,1; Frameworks 1,05; Industry 0,9 và Funding 0,85. Tin ra mắt model và sản phẩm mới giờ xếp trên tin thị trường và kinh doanh.",
    },
  },
  {
    date: "2026-10-16",
    text: {
      en: "anyrouter/auto left the scoring and clustering chain after it answered 0 of 97 calls in a week. When the first model stalls, Claude Sonnet now has time to answer, so the same event under two headlines still merges into one story.",
      vi: "anyrouter/auto bị bỏ khỏi chuỗi chấm điểm và gom tin vì trong một tuần không trả lời được lần nào trong 97 lần gọi. Khi model đầu bị treo, Claude Sonnet giờ có đủ thời gian trả lời, nên cùng một sự kiện dưới hai tiêu đề vẫn được gộp thành một tin.",
    },
  },
  {
    date: "2026-10-16",
    text: {
      en: "Hacker News stories need 20 points to come in.",
      vi: "Tin từ Hacker News cần đạt 20 điểm mới được lấy vào.",
    },
  },
];
