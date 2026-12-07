# Flight Booking Conversion Assistant

LEAN CANVAS / LECTURE 12  
Prepared by JIANG YUANHAO

## 1. Problem

1. Most flight booking attempts end without payment, and the overall booking rate hides which travelers were close to buying.
2. Follow-ups (e-mails, calls, offers) go to everyone or to no one, so money is wasted on unlikely buyers and likely buyers are missed.
3. Staff rebuild the same comparisons by hand each week and cannot tell whether a follow-up actually caused a booking.

### Current workaround

One abandoned-booking e-mail is sent to everyone. An analyst sometimes builds a spreadsheet of segments, but nobody measures the effect against a control group.

## 2. Customer segments

### Paying customer

An online travel agency that sells flights through its own checkout. Its e-commerce lead owns the conversion budget.

### Day-to-day user

A growth or CRM manager who decides which unfinished bookings to follow up and how.

### Early adopters

Small teams that keep completed and incomplete attempts, can export booking data, and can contact travelers who started a booking.

## 3. Unique value proposition

**Which unfinished bookings can we still win back?**

Each day, an agency gets a ranked follow-up list: each attempt's booking chance, the reasons behind it, and the follow-up that pays most. A random hold-out group proves the result.

### Example

A mobile traveler who added extra baggage and left at payment has a 55% booking chance: an agent calls. A 12% attempt gets a reminder. A 1% attempt is not contacted.

## 4. Solution

1. Check each export for missing fields or outcomes before scoring it.
2. A random forest predicts each attempt's booking chance (calibrated); SHAP-style attribution explains it.
3. Code picks the most profitable follow-up; an LLM agent briefs the team and drafts messages. A manager approves; a hold-out group measures the real effect.

## 5. Unfair advantage

With each agency’s permission, record which follow-ups won back which travelers, measured against hold-out groups.

Over time, those measured win-back rates make each agency's list more accurate. A new provider would need many campaigns to rebuild them.

## 6. Revenue streams

Test US$99 per agency per month for daily follow-up lists, weekly reports and campaign measurement.

At a US$50 margin per booking, about two extra bookings a month cover the fee. Test that in paid pilots.

## 7. Cost structure

Development and maintenance cover CSV mapping, model training and calibration, secure storage and agency onboarding.

Per agency, track Python scoring, language-model calls and support time. Contact costs (SMS, calls) are the agency's own.

## 8. Key metrics

In my thesis test set, 31.64% of the top-ranked fifth of attempts ended in a booking.

Pilot measures: extra bookings and profit versus the hold-out group, return on follow-up cost, hours saved and paid renewals. The web app records these on its Pilot Metrics page.

## 9. Channels

Offer agencies a free scored list of their own abandoned bookings via direct outreach and travel-tech meetups.

Deliver lists via a web app. Seek referrals from booking software vendors.
