# Flight Booking Conversion Assistant — Demo Script（演示讲稿）

英文照读，括号里是中文备注。网站：<https://flight-ai.top>。总长约 5 分钟。

---

## 0. 开讲前（中文）

1. 打开 <https://flight-ai.top>，点 **Admin** 角色卡进入（管理员能看到所有按钮）。语言选 English。
2. 确认首页是 **1 · Win-back list**，标题写着 "41,800 booking attempts were not completed; … are worth winning back"。
3. 先点一次 **AI: brief the team & draft messages**，确认能跑完（没配 AI key 时显示 "Rule-based · no AI used"，也能演示）。
4. 画布 PDF（`docs/Flight_Booking_Lean_Canvas.pdf`）放在另一个标签页。浏览器放大到 110%。
5. 演示网站每晚 4 点自动恢复原样，不用担心演示时改乱。

**一句话讲清楚这个项目：**
> "My product predicts which unfinished flight bookings can still be won back, explains why, and decides how to follow up — then proves the result with a control group."
>（我的产品预测哪些没完成的机票预订还能追回来，解释原因，决定怎么跟进，最后用对照组证明效果。）

**主线（左边导航的 1–4）：** 1 名单（预测 + 决策）→ 2 原因（解释）→ 3 活动（执行 + 验证）→ 4 模型（可信度）。

---

## 1. 开场 + 画布（约 1 分钟）｜画布 PDF

> "Hello Professor. My project is the Flight Booking Conversion Assistant, for online travel agencies."
>（项目名，给在线旅行社用。）

> "On airline websites, about 88 percent of booking attempts end without payment. Agencies send the same reminder to everyone, or nothing at all, and they never know if it worked."
>（航司网站约 88% 的预订没有付款。旅行社要么给所有人发同样的提醒，要么不发，也不知道有没有用。）

> "My value proposition: which unfinished bookings can we still win back — and how? Every day, the agency gets a ranked follow-up list with the booking chance, the reasons, and the follow-up that pays most."
>（价值主张：哪些没完成的预订还能追回、怎么追。每天给一份排好序的跟进名单。）

> "The price is 99 dollars a month. At about 50 dollars margin per booking, two extra bookings a month pay for it."
>（每月 99 美元；每单毛利约 50 美元，每月多 2 单就回本。）

---

## 2. 今日挽回名单（约 1.5 分钟）｜1 · Win-back list

> "This is real public data from British Airways: 50,000 booking attempts. 41,800 did not end in a booking."
>（英航公开数据，5 万次预订尝试，41,800 次没完成。）

> "My random forest model gives each one a booking chance. Then code compares cost and profit and picks the best follow-up: an agent call for the most likely buyers, a 24-hour price lock for likely ones, a reminder for the rest — and nothing where it would not pay."
>（模型给每个人算购买概率；代码比较成本和收益，选最划算的跟进：最可能买的打电话，比较可能的锁价，其余发提醒，不划算的不联系。）

（指三张卡片）
> "So it is not 'contact everyone'. It is about 1,150 contacts a day, with an expected profit after costs."
>（不是"全部联系"，而是每天约 1,150 个，并算出扣除成本后的预期利润。）

（点 **AI: brief the team & draft messages**）
> "The AI agent calls three tools — the plan, the profile of each group, and past campaign results — and writes a briefing and the follow-up messages. The AI writes; the numbers come from code."
>（AI agent 调用三个工具，写简报和文案。文字是 AI 写的，数字都是代码算的。）

（指利润曲线）
> "This curve shows why the list stops where it does: the last contacts barely pay."
>（曲线说明名单为什么停在这里：越往后越不赚钱。）

---

## 3. 预测与原因（约 1 分钟）｜点名单第一行 → 2 · Booking chance & reasons

> "Here is one traveler: 79 percent booking chance, compared with 11 percent for a typical attempt. The green bars raise the chance and the red bars lower it — here the route and the booking market matter most."
>（这个人购买概率 79%，普通人 11%。绿色条拉高概率，红色条拉低；这个人主要是航线和国家拉高。演示时按屏幕上实际显示的条形讲。）

（在 What-if 里改：channel → Mobile 或去掉 baggage，点 **Recalculate chance**）
> "I can change the attempt and see the chance move. This tells the agency what to change in checkout, for example showing baggage earlier on mobile."
>（改条件看概率怎么变，帮旅行社想到结账页该改什么。）

（往下滚到全局影响）
> "Across all attempts, these are the patterns the model learned. They are correlations, not proven causes — that is why we test."
>（这是模型学到的规律，是相关不是因果，所以要测试。）

---

## 4. 挽回活动与效果验证（约 1 分钟）｜3 · Campaigns & proof

> "When the manager approves a campaign, the system holds out 10 percent at random and does not contact them. After the campaign, the difference in booking rate is the real effect."
>（经理批准后，系统随机留 10% 不联系。结束后两组出票率的差，才是真实效果。）

（指 CMP-001 示例）
> "This example has simulated results. Reminders worked: 2.4 percent booked after contact versus 1.0 percent in the hold-out, p below 0.05. For agent calls, the hold-out was too small to tell — the app says so honestly."
>（示例是模拟结果：提醒有效；客服电话对照组太小，无法判断，系统会如实说明。）

> "Measured win-back rates replace my starting assumptions, so next week's list is more accurate. That record is my unfair advantage."
>（测出来的比例替换假设，下次名单更准。这份记录就是我的壁垒。）

---

## 5. 模型可信度 + 收尾（约 30 秒）｜4 · Model studio（往下滚）

> "Can the chances be trusted? When the model says 30 percent, about 30 percent book. And the top 20 percent by chance contain more than half of all bookings."
>（模型说 30%，实际约 30% 出票；概率最高的 20% 里包含一半以上的订单。）

> "My limits: this public data has no dates or prices, so value per booking is an assumption, and the model was checked on its own training data. My next step is a pilot with one agency to measure extra bookings against the hold-out group. Thank you."
>（局限：公开数据没有日期和票价，金额是假设，模型是在训练数据上检查的。下一步：找一家旅行社试点，用对照组测量多出的订单。谢谢。）

---

## 6. 可能被问到的问题（中文要点 + 英文回答）

**Q: Is this prediction or analysis?**
> "Both. Prediction gives each attempt a booking chance; explanation shows why; the decision step turns it into a follow-up with an expected profit; the hold-out test proves the effect."
>（都有：预测 → 解释 → 决策 → 验证。）

**Q: Where does the AI agent come in?**
> "The model and the statistics are code. The LLM agent uses them as tools to brief the team and write the messages. Without an API key, it falls back to rules and says so."
>（模型和统计是代码；LLM agent 把它们当工具用，写简报和文案；没有 key 时用规则并明确标注。）

**Q: Why should an agency trust the win-back rates?**
> "At first they are assumptions, clearly labelled. Every campaign has a random hold-out group, and the measured rates replace the assumptions."
>（一开始是标明的假设；每次活动的对照组会测出真实比例来替换。）

**Q: How is it different from a normal abandoned-cart e-mail tool?**
> "Those send the same e-mail to everyone. Mine decides who to contact and how, based on each traveler's booking chance and the cost, and it measures the real effect."
>（普通工具给所有人发同样的邮件；我的按每个人的概率和成本决定联系谁、怎么联系，并测量真实效果。）
