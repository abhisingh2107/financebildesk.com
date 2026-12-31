# Auric — up to date changes included

## TDM
- Entry fees UI + API: ₹20, ₹30, ₹50, ₹100, ₹250, ₹500
- Neon SQL: run migrations/0021_tdm_fees_20_30.sql once (create_tdm_match allows 2000/3000 paise)
- 3 min lobby timeout if no opponent → auto cancel + refund
- Cancel request: Agree / Reject within 3 min, else auto cancel + both refund
- createMatch uses DB function create_tdm_match (same as before)

## Referral
- Profile: your code + apply friend code
- Signup: optional referral code field
- Reward: ₹10 + ₹10 after referred user completes 2 TDM matches

## Work section
- Calling/QR redirected; YT Work + Campaign Work added
- Campaign: process, links, important, 2 screenshots proof
- YT: video URL + 2 screenshots proof

## Rewards
- Daily/Monthly TDM milestone rewards wired to settled matches

## Tournaments
- Room only for registered + live
- Result proof / prize slots / team invite (duo-squad)
- Winner history fields

## Note
Daily streak was removed per request.
