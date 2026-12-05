# Flight Booking Conversion Assistant — Demo Script（演示讲稿）

英文照读，括号里是中文备注。操作截图见同一文件夹里的 `guide_1_this_week.png`、`guide_2_test_log.png`、`guide_3_ask.png`（红色编号 = 点击顺序）。

---

## 0. 开讲前（中文）

1. 打开网页版（Claude 里的链接），刷新一次，确认左边大字是 **"Mobile: 10.8% … 15.5% for Internet"**。
2. 先自己点一次 **"Ask the AI agent to choose and draft"**，出现授权选"允许"，确认能跑完。然后点 **Load sample export** 恢复原样。
3. 如果 Test log 里有之前测试留下的记录：点两次 **Reset log**。
4. 画布 PDF 放在另一个标签页。浏览器放大到 110–125%。
5. 没网或 AI 不能用时：双击 `2_app/offline/Flight_Booking_Assistant_offline.html`，除了 AI 按钮，其他都能演示。

**一句话讲清楚这个项目：**
> "My agent works like a data analyst. It finds which customers stop before paying, checks the reason, and suggests one website change to test."
>（我的 agent 像一个数据分析员：找出哪类客户没付款就离开，检查原因，建议网站测试一个改动。）

**页面结构：** This week 页 = 结论（左边"发现了什么"，右边"建议怎么做"）；1、2、3 标签页 = 每一步的详细证据；Test log = 实验记录。

---

## 1. 开场 + 画布（约 1 分钟）｜画布 PDF

> "Hello Professor. My project is the Flight Booking Conversion Assistant. It is an AI agent for online travel agencies."
>（项目名，给在线旅行社用的 AI agent。）

> "Many people start booking a flight but do not pay. Agencies don't know which customers leave, or what to change."
>（很多人开始订票却没付款；旅行社不知道是哪类人流失、该改什么。）

> "My customer is the online travel agency. The daily user is the growth manager."
>（客户是在线旅行社，每天使用的是增长经理。）

> "Every week, my agent gives them one problem to check and one test to run, on one page."
>（每周给一个问题、一个实验方案，放在一页上。）

> "I plan to charge 99 dollars per month. Now let me show you the agent."
>（计划每月 99 美元。现在演示。）

---

## 2. This week 左边：发现了什么（约 1 分钟）

**② 手指划过顶部 5 个格子**
> "The agent works in five steps: check the data, compare groups, check with a model, write a test plan, and get the manager's approval."

**③ 指左边大字**
> "I used 50,000 booking records. The agent found that mobile users book less: 10.8%, versus 15.5% on the web."

**④ 指 "Verify it yourself"**
> "Anyone can check this number in Excel with this filter."

**指 "Same-country check"**
> "Is it because mobile users come from different countries? No. If web users came from the same countries, the web rate would be 17.5%. The gap gets bigger."
>（是不是因为手机用户来自不同国家？不是。换成同样的国家，差距反而更大。）

> "But this does not tell us why. Maybe the mobile page is hard to use, or maybe people search on the phone and pay on a computer."
>（但这还说明不了原因：可能手机页面难用，也可能手机上查、电脑上买。）

**指 "Other clear gaps"（先回答教授可能的问题）**
> "Australia has a bigger gap, but the website cannot change where travelers come from. The agent chooses the biggest problem the website can change."
>（澳大利亚差距更大，但网站改不了客人来自哪里。agent 选网站能改的问题里最大的。）

---

## 3. This week 右边：建议怎么做（约 1 分钟）

**⑥ 指加粗的 "Change to test"**
> "The test: add one-tap mobile payment, like Apple Pay. Half of mobile users see it, half see the old page."

> "We don't test a shorter form, because the test log shows that idea was already tested with no clear result."
>（不测短表格，因为记录显示已经测过，没有明显效果。）

**指 "Sample needed" 和 "Duration"**
> "We need about 3,500 users per group. If this data covers four weeks, the test takes about six weeks."

**指 "Risks" 第一条**
> "The main risk: some people search on mobile and pay on a computer. The test will show if the page is really the problem."

---

## 4. AI agent → 审批 → Test log（约 1 分钟）

**⑦ 点 "Ask the AI agent to choose and draft"**
> "Now the AI agent does this itself. This box shows each step: it checks the data, the model, and past tests, then writes the plan. All numbers come from code, so the AI cannot make up numbers."

（AI 选出的内容可能和刚才不同，照屏幕上的新内容读。）

**⑧ 填名字 → 打勾 → 点 "Approve and log"**
> "The AI cannot change the website. A manager must approve."

**⑨ 点 "Test log"**
> "Every test and its result is saved here. Next week, the agent reads this record, so it learns what works for each agency. A new competitor cannot copy this history."

**⑩（有时间再做）点 "Ask the analyst agent"，点第一个示例问题**
> "The manager can also ask questions in plain English."

---

## 5. 模型页（只在教授问到时打开）

> "My thesis model: in the top fifth, 31.6% of people book, about double the 15% average. The web model reaches 38%, because it encodes routes and countries as past booking rates — formula 4-4 in my thesis."

教授问 "Why is Mobile channel so small on this chart?" 时：
> "This is the average over all users. Only 11% use mobile. Route and country matter most, but the website cannot change them. The agent looks for the biggest problem the website can change."

---

## 6. 遇到的问题 + 提问

> "I am facing two problems. First, this is public data: it has no dates, and it cannot link the same person on phone and computer. I need a real travel agency for a pilot. Second, every agency's data is different, so the model must be retrained for each agency."

> "Professor, I have three questions."
> 1. "What is the weakest part of my Lean Canvas?"（画布哪部分最弱？）
> 2. "Is this enough to be an AI agent, or should the AI do more by itself?"（这样算 AI agent 吗？）
> 3. "How can I find a real travel agency to test it?"（怎么找真实旅行社测试？）

**结尾：**
> "My next step is a paid pilot with one agency, to measure hours saved and test results. Thank you."

---

## 教授可能问的问题

| 问题 | 英文回答 | 中文 |
| --- | --- | --- |
| Why is it an agent, not a dashboard? | "A dashboard only shows numbers. My agent decides what to test, calls tools to check it, and writes the plan." | 它自己做决定、调用工具 |
| How do you stop hallucination? | "All numbers come from code. The AI only chooses and explains." | 数字由代码算 |
| Are you sure it is a mobile problem? | "The gap is real and not explained by country. The cause is not proven yet — that is why we test." | 差距确定，原因待实验证明 |
| Which tool did you use? | "I built it with Claude. I also wrote a build spec, so the same app can be built in Google AI Studio." | Claude 做的，另有 AI Studio 说明书 |
| Analysis or prediction? | "Mainly analysis, with a prediction model to check the pattern. The output is one recommended test." | 分析为主，预测为辅 |
| Only this dataset? | "Any export with the same 14 columns works. The model should be retrained for each agency." | 同样 14 列都能用 |
| Why would agencies pay? | "It saves analyst time — four hours a month covers the fee — and they get a test that is ready to run." | 省时间、直接能执行 |

## 救急句子

- 听不懂："Sorry, could you say that again more slowly?"
- 争取时间："That's a good question. Let me show you on the screen."
- 答不上："That's a good point. I will think about it and improve my project."
- AI 按钮不工作："The AI step needs a connection right now. The plan is already here." → 直接做第 ⑧ 步。
