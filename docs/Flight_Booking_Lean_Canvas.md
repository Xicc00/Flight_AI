# Flight Booking Conversion Assistant

LEAN CANVAS / LECTURE 12  
Prepared by JIANG YUANHAO

## 1. Problem

1. The overall booking rate hides which routes and sales channels have low completion rates.
2. Staff rebuild the same comparisons by hand for each weekly review.
3. When a group books less often, staff still need to choose a change worth testing.

### Current workaround

A spreadsheet or sales dashboard shows the gap. An analyst still has to check the sample size, interpret the pattern and design a test.

## 2. Customer segments

### Paying customer

An online travel agency that sells flights through its own checkout. Its e-commerce lead owns the conversion budget.

### Day-to-day user

A product or growth manager who chooses and evaluates checkout experiments.

### Early adopters

Small teams that retain completed and incomplete attempts, can export booking data, and have enough traffic to run a controlled test.

## 3. Unique value proposition

**Which checkout change should we test next?**

Each week, an agency gets one booking pattern it can verify and one experiment it can run, with the evidence for both on a single page.

### Example experiment

Among mobile travelers who select extra baggage, test showing the baggage fee earlier. Compare completed bookings with the usual checkout.

## 4. Solution

1. Check each export for missing fields or outcomes. Flag small groups before comparing them.
2. A Python service (FastAPI, scikit-learn) compares groups, ranks attempts with a random forest and explains scores with SHAP-style attribution; an LLM agent calls these tools to choose the pattern.
3. Draft one test with a control group and a success metric. The agency manager approves any checkout change.

## 5. Unfair advantage

With each agency’s permission, record which checkout changes it tested, on which routes, and with what result.

Over time, that record could show which ideas are worth retesting for that agency. It would take a new provider multiple test cycles to rebuild.

## 6. Revenue streams

Test US$99 per agency per month for four weekly reports and experiment briefs.

At an assumed staff cost of US$25 per hour, four hours saved per month would cover the fee. Test that assumption in paid pilots.

## 7. Cost structure

Development and maintenance cover CSV mapping, model evaluation, secure storage and agency onboarding.

Per agency, track Python scoring, language-model calls and staff time spent checking flagged reports.

## 8. Key metrics

In my thesis test set, 31.64% of the top-ranked fifth of attempts ended in a booking.

Pilot measures include hours saved per report, paid renewals and the difference in booking rates between test and control groups. The web app records these, with approval and test win rates, on its Pilot Metrics page.

## 9. Channels

Offer agencies a sample report via direct outreach and travel-tech meetups.

Deliver briefs via a web app. Seek referrals from booking software vendors.
