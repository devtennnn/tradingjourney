#!/usr/bin/env python3
"""Eight more foundation lessons for the AROM Academy (EN + KM), and where they sit in the outline.
Run: python3 tools/academy_lessons_more.py > supabase/sql/academy-foundations-more.sql
The SQL inserts the lessons, their quiz answer keys, and moves the existing lessons' order numbers so the new ones fit in.
Pictures: academy/<name>[-km].png from tools/academy_diagrams3.py. All numbers in the lessons are examples, not market data."""
import json

# (id, chapter, ord, free, mins, title_en, title_km, body_en, body_km, quiz, answers)
LESSONS = []

def lesson(**k): LESSONS.append(k)

# ---------------------------------------------------------------- chapter 1
lesson(id='found-markets', chapter=1, ord=2, free=True, mins=6,
 title_en='Markets and symbols', title_km='ទីផ្សារ និង Symbol',
 body_en='''At a broker you trade **symbols**. Each symbol is one market, for example XAUUSD for gold or EURUSD for the euro against the US dollar.

![Markets and symbols](/academy/markets.png)

## How to read a symbol
- The **first part (base)** is what you buy or sell.
- The **second part (quote)** is the currency the price is shown in.
- EURUSD at 1.0850 means 1 euro costs 1.0850 US dollars. Buying EURUSD means you expect the euro to rise against the dollar.
- XAUUSD at 3,700.00 means one ounce of gold costs 3,700 dollars (example price).

## The main groups
- **Forex**: currency pairs such as EURUSD, GBPUSD and USDJPY. Open 24 hours, Monday to Friday.
- **Metals**: gold (XAUUSD) and silver (XAGUSD). Gold is the main market on AROM.
- **Crypto**: BTCUSD, ETHUSD. Many brokers offer them on weekends too.
- **Indices**: a basket of company shares, such as US30, NAS100 and US500.

## You trade the price, not the gold
At most brokers these are **CFDs**: a contract on the price. You can buy (profit if price rises) or sell (profit if price falls), but you do not own real gold or coins.

> Start with one market. Learning how gold moves, its sessions and its news is easier than watching ten symbols.''',
 body_km='''នៅ Broker អ្នក trade **Symbol**។ Symbol នីមួយៗជាទីផ្សារមួយ ឧទាហរណ៍ XAUUSD សម្រាប់មាស ឬ EURUSD សម្រាប់អឺរ៉ូធៀបនឹងដុល្លារអាមេរិក។

![ទីផ្សារ និង Symbol](/academy/markets-km.png)

## របៀបអាន Symbol
- **ផ្នែកទីមួយ (Base)** គឺអ្វីដែលអ្នកទិញ ឬលក់។
- **ផ្នែកទីពីរ (Quote)** គឺរូបិយប័ណ្ណដែលតម្លៃត្រូវបានបង្ហាញ។
- EURUSD នៅ 1.0850 មានន័យថា 1 អឺរ៉ូ ថ្លៃ 1.0850 ដុល្លារ។ ទិញ EURUSD មានន័យថាអ្នករំពឹងថាអឺរ៉ូនឹងឡើងធៀបនឹងដុល្លារ។
- XAUUSD នៅ 3,700.00 មានន័យថាមាស 1 អោន ថ្លៃ 3,700 ដុល្លារ (តម្លៃឧទាហរណ៍)។

## ក្រុមសំខាន់ៗ
- **Forex**: គូរូបិយប័ណ្ណ ដូចជា EURUSD, GBPUSD និង USDJPY។ បើក 24 ម៉ោង ពីថ្ងៃច័ន្ទ ដល់ថ្ងៃសុក្រ។
- **លោហៈ**: មាស (XAUUSD) និងប្រាក់ (XAGUSD)។ មាសជាទីផ្សារចម្បងនៅ AROM។
- **Crypto**: BTCUSD, ETHUSD។ Broker ជាច្រើនឲ្យ trade ចុងសប្តាហ៍ផងដែរ។
- **Index**: ក្រុមភាគហ៊ុនក្រុមហ៊ុនជាច្រើន ដូចជា US30, NAS100 និង US500។

## អ្នក trade តម្លៃ មិនមែនមាសពិតទេ
នៅ Broker ភាគច្រើន ទាំងនេះជា **CFD**: កិច្ចសន្យាលើតម្លៃ។ អ្នកអាចទិញ (ចំណេញបើតម្លៃឡើង) ឬលក់ (ចំណេញបើតម្លៃចុះ) ប៉ុន្តែអ្នកមិនបានកាន់កាប់មាស ឬកាក់ពិតទេ។

> ចាប់ផ្តើមជាមួយទីផ្សារតែមួយ។ រៀនពីរបៀបដែលមាសដើរ វគ្គ និងព័ត៌មានរបស់វា ងាយជាងមើល 10 Symbol។''')

lesson(id='found-pips', chapter=1, ord=3, free=True, mins=7,
 title_en='Pips, points and lot value', title_km='Pip, Point និងតម្លៃ Lot',
 body_en='''Before your first trade you must know one thing: **how much money one move is worth**. That depends on the market and the lot size.

![Pips and lot value](/academy/pip-value.png)

## Forex: the pip
- For EURUSD, one **pip** is 0.0001 (1.0850 to 1.0851).
- 1.00 lot is 100,000 euros, so one pip is worth about **$10**. 0.10 lot is $1 per pip, 0.01 lot is $0.10.
- Pairs with JPY use 0.01 as the pip, so their value is a little different.

## Gold: think in dollars of price
- 1.00 lot of gold is usually 100 ounces, so every **$1** the price moves is **$100** profit or loss.
- 0.10 lot = $10 per $1 move. 0.01 lot = $1 per $1 move.
- Example: you buy 0.10 lot at 3,700 and close at 3,705. The price moved $5, so the profit is 5 × $10 = **$50**. If it had fallen to 3,695, you would lose $50.
- Brokers call the smallest step a "point" and some call 10 points a "pip". The names differ; the dollar maths does not.

## Check your broker
Contract size can differ by broker and by symbol. In MT5, right-click the symbol in Market Watch and open **Specification** to see the contract size.

> You never need to do this by hand: the Position Calc in Tools turns your risk in dollars into a lot size.''',
 body_km='''មុន trade ដំបូង អ្នកត្រូវដឹងរឿងមួយ៖ **ចលនាមួយមានតម្លៃប៉ុន្មានលុយ**។ វាអាស្រ័យលើទីផ្សារ និងទំហំ Lot។

![Pip និងតម្លៃ Lot](/academy/pip-value-km.png)

## Forex: Pip
- សម្រាប់ EURUSD **1 pip** គឺ 0.0001 (ពី 1.0850 ទៅ 1.0851)។
- 1.00 lot ស្មើ 100,000 អឺរ៉ូ ដូច្នេះ 1 pip មានតម្លៃប្រហែល **$10**។ 0.10 lot ស្មើ $1 ក្នុង 1 pip ហើយ 0.01 lot ស្មើ $0.10។
- គូដែលមាន JPY ប្រើ 0.01 ជា pip ដូច្នេះតម្លៃរបស់វាខុសបន្តិច។

## មាស: គិតជាដុល្លារនៃតម្លៃ
- មាស 1.00 lot ជាធម្មតាស្មើ 100 អោន ដូច្នេះរាល់ពេលតម្លៃដើរ **$1** គឺចំណេញ ឬខាត **$100**។
- 0.10 lot = $10 ក្នុងតម្លៃដើរ $1។ 0.01 lot = $1 ក្នុងតម្លៃដើរ $1។
- ឧទាហរណ៍៖ អ្នកទិញ 0.10 lot នៅ 3,700 ហើយបិទនៅ 3,705។ តម្លៃដើរ $5 ដូច្នេះចំណេញ 5 × $10 = **$50**។ បើវាធ្លាក់ដល់ 3,695 អ្នកនឹងខាត $50។
- Broker ហៅជំហានតូចបំផុតថា "point" ហើយខ្លះហៅ 10 point ថា "pip"។ ឈ្មោះខុសគ្នា ប៉ុន្តែការគណនាជាដុល្លារដូចគ្នា។

## ពិនិត្យ Broker របស់អ្នក
ទំហំ Contract អាចខុសគ្នាតាម Broker និងតាម Symbol។ ក្នុង MT5 ចុចស្តាំលើ Symbol ក្នុង Market Watch ហើយបើក **Specification** ដើម្បីមើលទំហំ Contract។

> អ្នកមិនចាំបាច់គណនាដោយដៃទេ៖ Position Calc ក្នុង Tools ប្តូរហានិភ័យជាដុល្លារ ទៅជាទំហំ Lot ឲ្យអ្នក។''')

lesson(id='found-patterns', chapter=1, ord=5, free=True, mins=6,
 title_en='Three candle patterns', title_km='គំរូទៀន 3',
 body_en='''Some candles show clearly who won a fight between buyers and sellers. Three are worth knowing first.

![Three candle patterns](/academy/candle-patterns.png)

## Pin bar (hammer)
A small body with a **long wick** on one side, at least twice the body. A long lower wick after a drop means sellers pushed price down, but buyers pushed it all the way back. At support it can mean the drop is running out.

## Engulfing
A candle whose body **covers the whole body** of the candle before it. A bullish engulfing (green covers red) after a drop shows buyers taking control. A bearish engulfing is the opposite, at resistance.

## Doji
Open and close are almost the same: a tiny body. It means **indecision**. A doji alone is not a signal; wait for the next candle to see who wins.

## Location matters more than the shape
- A pattern in the middle of nowhere means little.
- The same pattern **at a clear level**, in the direction of the trend, is much stronger.
- Wait for the candle to **close**. Before it closes, a pin bar can still become a big red candle.

> In the A+ checklist the pattern is only the trigger. Trend and location come first.''',
 body_km='''ទៀនខ្លះបង្ហាញយ៉ាងច្បាស់ថា អ្នកណាឈ្នះក្នុងការប្រកួតរវាងអ្នកទិញ និងអ្នកលក់។ គំរូ 3 នេះគួរដឹងមុនគេ។

![គំរូទៀន 3](/academy/candle-patterns-km.png)

## Pin bar (Hammer)
តួតូច ជាមួយ **Wick វែង** ម្ខាង យ៉ាងហោចណាស់ពីរដងនៃតួ។ Wick ខាងក្រោមវែងក្រោយការធ្លាក់ មានន័យថាអ្នកលក់រុញតម្លៃចុះ ប៉ុន្តែអ្នកទិញរុញវាត្រលប់មកវិញទាំងអស់។ នៅ Support វាអាចមានន័យថាការធ្លាក់ជិតអស់កម្លាំង។

## Engulfing
ទៀនដែលតួរបស់វា **គ្របពេញតួ** ទៀនមុនវា។ Bullish engulfing (បៃតងគ្របក្រហម) ក្រោយការធ្លាក់ បង្ហាញថាអ្នកទិញកំពុងគ្រប់គ្រង។ Bearish engulfing គឺផ្ទុយពីនេះ នៅ Resistance។

## Doji
Open និង Close ស្ទើរតែស្មើគ្នា៖ តួតូចបំផុត។ វាមានន័យថា **មិនទាន់សម្រេចចិត្ត**។ Doji តែឯង មិនមែនជាសញ្ញាទេ។ រង់ចាំទៀនបន្ទាប់ ដើម្បីមើលថាអ្នកណាឈ្នះ។

## ទីតាំងសំខាន់ជាងរូបរាង
- គំរូនៅកណ្តាលគ្មានកម្រិតអ្វី មានន័យតិចតួច។
- គំរូដដែល **នៅកម្រិតច្បាស់** តាមទិស Trend មានកម្លាំងខ្លាំងជាងច្រើន។
- រង់ចាំទៀន **បិទ** សិន។ មុនពេលបិទ Pin bar នៅតែអាចក្លាយជាទៀនក្រហមធំបាន។

> ក្នុង A+ checklist គំរូទៀនគ្រាន់តែជា Trigger។ Trend និងទីតាំងមកមុន។''')

lesson(id='found-timeframes', chapter=1, ord=6, free=True, mins=6,
 title_en='Timeframes and the top-down view', title_km='Timeframe និងការមើលពីលើចុះក្រោម',
 body_en='''The same market looks different on each **timeframe**. M15 means each candle is 15 minutes, H1 one hour, H4 four hours, D1 one day.

![Top-down with three timeframes](/academy/timeframes.png)

## Why use more than one
A lower timeframe shows details but also a lot of noise. A higher timeframe shows the real direction. Traders who only watch M1 or M5 often trade against the bigger move without knowing it.

## Top-down in three steps
- **Direction (D1 or H4)**: is price making higher highs and higher lows, or lower ones? Trade only in that direction.
- **Level (H1)**: mark the support, resistance or zone where you want price to come back to.
- **Entry (M15 or M5)**: when price reaches your level, wait for a trigger candle there, such as an engulfing.

## Simple rules
- Keep a ratio of about 4 to 6 between timeframes, for example H4, H1, M15.
- If the higher timeframe is unclear or sideways, trade smaller or not at all.
- Pick your set of timeframes and keep it. Switching timeframes until you find a signal is a common mistake.

> On the AROM chart, switch with the buttons above the chart: check H4 first, then come down.''',
 body_km='''ទីផ្សារតែមួយមើលទៅខុសគ្នាលើ **Timeframe** នីមួយៗ។ M15 មានន័យថាទៀនមួយស្មើ 15 នាទី H1 មួយម៉ោង H4 បួនម៉ោង D1 មួយថ្ងៃ។

![Top-down ជាមួយ Timeframe 3](/academy/timeframes-km.png)

## ហេតុអ្វីប្រើលើសពីមួយ
Timeframe តូចបង្ហាញលម្អិត ប៉ុន្តែក៏មានសំឡេងរំខានច្រើនដែរ។ Timeframe ធំបង្ហាញទិសដៅពិត។ Trader ដែលមើលតែ M1 ឬ M5 ច្រើនតែ trade ផ្ទុយចលនាធំ ដោយមិនដឹងខ្លួន។

## Top-down ក្នុង 3 ជំហាន
- **ទិសដៅ (D1 ឬ H4)**: តើតម្លៃកំពុងបង្កើត High ខ្ពស់ជាង និង Low ខ្ពស់ជាង ឬទាបជាង? Trade តែតាមទិសនោះ។
- **កម្រិត (H1)**: គូស Support, Resistance ឬតំបន់ដែលអ្នកចង់ឲ្យតម្លៃត្រលប់មក។
- **ចំណុចចូល (M15 ឬ M5)**: ពេលតម្លៃមកដល់កម្រិតរបស់អ្នក រង់ចាំទៀន Trigger នៅទីនោះ ដូចជា Engulfing។

## ច្បាប់សាមញ្ញ
- រក្សាសមាមាត្រប្រហែល 4 ទៅ 6 រវាង Timeframe ឧទាហរណ៍ H4, H1, M15។
- បើ Timeframe ធំមិនច្បាស់ ឬដើរចំហៀង trade តូចជាងមុន ឬកុំ trade។
- ជ្រើសក្រុម Timeframe របស់អ្នក ហើយរក្សាវា។ ការប្តូរ Timeframe រហូតរកឃើញសញ្ញា ជាកំហុសទូទៅ។

> នៅលើ Chart របស់ AROM ប្តូរដោយប៊ូតុងខាងលើ Chart៖ មើល H4 មុន រួចចុះមកក្រោម។''')

N_EN = 'Check the **News** page before every session.'
lesson(id='found-news', chapter=1, ord=8, free=True, mins=7,
 title_en='Economic news and the calendar', title_km='ព័ត៌មានសេដ្ឋកិច្ច និងប្រតិទិន',
 body_en='''Some data releases from the United States can move gold several dollars within seconds. You do not have to trade the news, but you must **know when it comes**.

![Economic news and gold](/academy/news.png)

## The big three (Cambodia time)
- **NFP (jobs report)**: usually the first Friday of the month, 20:30 from November to March, 19:30 from March to November.
- **CPI (inflation)**: once a month, same time as NFP.
- **FOMC (Fed interest rate decision)**: eight times a year, around 02:00 (01:00 in US summer time), then a press conference.

## What happens around a release
- Before: price often goes quiet.
- At the release: a fast move, long wicks in both directions, and the **spread widens**. Stops can be filled worse than planned (slippage).
- What moves price is the result **compared with the forecast**, not the number alone. A bigger surprise means a bigger move. The direction is never guaranteed.

## Simple rules
- ''' + N_EN + ''' Red (high impact) USD events matter most for gold.
- Do not open a new trade in the minutes just before a high-impact release.
- Already in a trade? Consider taking partial profit, moving the stop to entry, or closing.
- Wait a few minutes after the release for the spread to return to normal.

> AROM can alert you 30 minutes and 5 minutes before USD news: Profile → Alerts.''',
 body_km='''ទិន្នន័យខ្លះពីសហរដ្ឋអាមេរិក អាចធ្វើឲ្យមាសដើរច្រើនដុល្លារក្នុងរយៈពេលប៉ុន្មានវិនាទី។ អ្នកមិនចាំបាច់ trade ព័ត៌មានទេ ប៉ុន្តែអ្នកត្រូវ **ដឹងថាវាចេញពេលណា**។

![ព័ត៌មានសេដ្ឋកិច្ច និងមាស](/academy/news-km.png)

## បីធំៗ (ម៉ោងកម្ពុជា)
- **NFP (របាយការណ៍ការងារ)**: ជាធម្មតាថ្ងៃសុក្រទីមួយនៃខែ ម៉ោង 20:30 ពីខែវិច្ឆិកា ដល់មីនា និង 19:30 ពីខែមីនា ដល់វិច្ឆិកា។
- **CPI (អតិផរណា)**: ម្តងក្នុងមួយខែ ម៉ោងដូច NFP។
- **FOMC (Fed សម្រេចអត្រាការប្រាក់)**: ប្រាំបីដងក្នុងមួយឆ្នាំ ប្រហែលម៉ោង 02:00 (01:00 ក្នុងរដូវក្តៅអាមេរិក) រួចមានសន្និសីទសារព័ត៌មាន។

## អ្វីកើតឡើងជុំវិញពេលព័ត៌មានចេញ
- មុន៖ តម្លៃច្រើនតែស្ងាត់។
- ពេលចេញ៖ ដើរលឿន Wick វែងទាំងសងខាង ហើយ **Spread រីកធំ**។ Stop អាចត្រូវបិទអាក្រក់ជាងគ្រោង (Slippage)។
- អ្វីដែលធ្វើឲ្យតម្លៃដើរ គឺលទ្ធផល **ធៀបនឹងការព្យាករ** មិនមែនលេខតែឯងទេ។ ភ្ញាក់ផ្អើលកាន់តែធំ ចលនាកាន់តែធំ។ ទិសដៅមិនដែលធានាទេ។

## ច្បាប់សាមញ្ញ
- ពិនិត្យទំព័រ **News** មុនរាល់វគ្គ។ ព្រឹត្តិការណ៍ USD ពណ៌ក្រហម (សំខាន់ខ្លាំង) សំខាន់បំផុតសម្រាប់មាស។
- កុំបើក trade ថ្មីក្នុងប៉ុន្មាននាទីមុនព័ត៌មានសំខាន់ចេញ។
- មាន trade កំពុងបើក? ពិចារណាបិទខ្លះយកចំណេញ រំកិល Stop ទៅ Entry ឬបិទ។
- រង់ចាំប៉ុន្មាននាទីក្រោយព័ត៌មាន ឲ្យ Spread ត្រលប់មកធម្មតាវិញ។

> AROM អាចជូនដំណឹងអ្នក 30 នាទី និង 5 នាទីមុនព័ត៌មាន USD៖ Profile → Alerts។''',
 quiz=[
  dict(q_en='In XAUUSD, what is the price shown in?', q_km='ក្នុង XAUUSD តម្លៃត្រូវបានបង្ហាញជាអ្វី?',
       opts_en=['Euros per ounce', 'US dollars per ounce of gold', 'Number of lots'], opts_km=['អឺរ៉ូក្នុងមួយអោន', 'ដុល្លារអាមេរិកក្នុងមាសមួយអោន', 'ចំនួន Lot']),
  dict(q_en='You buy 0.10 lot of gold and the price rises $5. About how much do you make?', q_km='អ្នកទិញមាស 0.10 lot ហើយតម្លៃឡើង $5។ អ្នកចំណេញប្រហែលប៉ុន្មាន?',
       opts_en=['$5', '$50', '$500'], opts_km=['$5', '$50', '$500']),
  dict(q_en='Where is a bullish pin bar most meaningful?', q_km='Pin bar ឡើង មានន័យខ្លាំងបំផុតនៅទីណា?',
       opts_en=['At a clear support, after a drop', 'Anywhere on the chart', 'In the middle of a range'], opts_km=['នៅ Support ច្បាស់ ក្រោយការធ្លាក់', 'កន្លែងណាក៏បាននៅលើ Chart', 'នៅកណ្តាលតំបន់ចំហៀង']),
  dict(q_en='In a top-down view, which timeframe decides the direction?', q_km='ក្នុងការមើល Top-down តើ Timeframe ណាសម្រេចទិសដៅ?',
       opts_en=['M1', 'M15', 'The higher one, such as H4 or D1'], opts_km=['M1', 'M15', 'Timeframe ធំ ដូចជា H4 ឬ D1']),
  dict(q_en='What usually happens to the spread at a big news release?', q_km='តើ Spread ជាធម្មតាប្រែប្រួលយ៉ាងណា ពេលព័ត៌មានធំចេញ?',
       opts_en=['It widens', 'It becomes zero', 'Nothing changes'], opts_km=['វារីកធំ', 'វាក្លាយជាសូន្យ', 'គ្មានអ្វីប្រែប្រួល']),
 ], answers=[1, 1, 0, 2, 0])

# ---------------------------------------------------------------- chapter 2
lesson(id='basics-broker', chapter=2, ord=1, free=False, mins=7,
 title_en='Choosing a broker safely', title_km='ជ្រើសរើស Broker ដោយសុវត្ថិភាព',
 body_en='''The broker holds your money and runs your trades. A good strategy is useless if you cannot withdraw. Check the broker **before** you deposit.

![Choosing a broker](/academy/broker-check.png)

## Check these first
- **Licence**: find the licence number on the broker site, then search for it on the **regulator's own website** (for example FCA in the UK, ASIC in Australia, CySEC in Cyprus, or SERC in Cambodia). A licence you cannot find there does not count.
- **Withdrawals**: deposit a small amount, trade a little on it, and withdraw. It should arrive in a few days without new fees.
- **Costs**: spread, commission and swap (the overnight fee) should be written clearly.
- **Tools**: a demo account and MetaTrader 5.
- **Negative balance protection**: a fast market cannot leave you owing money.

## Red flags: walk away
- Anyone who promises a fixed or guaranteed profit.
- An "account manager" who wants to trade for you or asks for your password.
- Being asked to pay into a personal bank account or wallet.
- Withdrawals that are delayed, or new "taxes" and fees before you can withdraw.
- Pressure: "deposit today, the bonus ends tonight".

## Account types
Standard accounts usually have a wider spread and no commission; raw or ECN accounts have a small spread plus a commission. For a small account, compare the **total cost** per lot, not the advertised spread.

> Deposit only money you can afford to lose. Practise on demo first.''',
 body_km='''Broker កាន់ប្រាក់របស់អ្នក និងដំណើរការ trade របស់អ្នក។ Strategy ល្អ គ្មានប្រយោជន៍ទេ បើអ្នកដកប្រាក់មិនបាន។ ពិនិត្យ Broker **មុន** ពេលដាក់ប្រាក់។

![ការជ្រើសរើស Broker](/academy/broker-check-km.png)

## ពិនិត្យចំណុចទាំងនេះមុន
- **អាជ្ញាប័ណ្ណ**: រកលេខអាជ្ញាប័ណ្ណនៅលើគេហទំព័រ Broker រួចស្វែងរកវានៅលើ **គេហទំព័ររបស់និយ័តករផ្ទាល់** (ឧទាហរណ៍ FCA នៅចក្រភពអង់គ្លេស ASIC នៅអូស្ត្រាលី CySEC នៅស៊ីប ឬ SERC នៅកម្ពុជា)។ អាជ្ញាប័ណ្ណដែលរកមិនឃើញនៅទីនោះ មិនរាប់ទេ។
- **ការដកប្រាក់**: ដាក់ប្រាក់តិចៗ trade បន្តិច ហើយដកចេញ។ វាគួរតែមកដល់ក្នុងប៉ុន្មានថ្ងៃ ដោយគ្មានកម្រៃថ្មី។
- **ថ្លៃចំណាយ**: Spread, Commission និង Swap (កម្រៃពេលយប់) គួរតែសរសេរយ៉ាងច្បាស់។
- **ឧបករណ៍**: គណនី Demo និង MetaTrader 5។
- **ការពារសមតុល្យអវិជ្ជមាន**: ទីផ្សារដើរលឿន មិនអាចធ្វើឲ្យអ្នកជំពាក់លុយបានទេ។

## សញ្ញាគ្រោះថ្នាក់៖ ដើរចេញ
- អ្នកណាដែលសន្យាចំណេញថេរ ឬធានាចំណេញ។
- "អ្នកគ្រប់គ្រងគណនី" ដែលចង់ trade ជំនួសអ្នក ឬសុំពាក្យសម្ងាត់របស់អ្នក។
- ត្រូវបានស្នើឲ្យបង់ចូលគណនីធនាគារ ឬកាបូបផ្ទាល់ខ្លួនរបស់បុគ្គល។
- ការដកប្រាក់យឺត ឬមាន "ពន្ធ" និងកម្រៃថ្មីៗ មុនពេលអ្នកអាចដកបាន។
- ការបង្ខំ៖ "ដាក់ប្រាក់ថ្ងៃនេះ Bonus ផុតយប់នេះ"។

## ប្រភេទគណនី
គណនី Standard ជាធម្មតាមាន Spread ធំជាង គ្មាន Commission។ គណនី Raw ឬ ECN មាន Spread តូច បូក Commission។ សម្រាប់គណនីតូច ប្រៀបធៀប **ថ្លៃសរុប** ក្នុងមួយ Lot មិនមែន Spread ដែលគេផ្សាយទេ។

> ដាក់តែប្រាក់ដែលអ្នកអាចខាតបាន។ ហាត់លើ Demo ជាមុនសិន។''',
 quiz=[
  dict(q_en='How do you check a broker licence?', q_km='តើអ្នកពិនិត្យអាជ្ញាប័ណ្ណ Broker ដោយរបៀបណា?',
       opts_en=['Trust the logo on the broker site', 'Search the licence number on the regulator\'s own website', 'Ask the broker\'s support chat'],
       opts_km=['ជឿលើ Logo នៅលើគេហទំព័រ Broker', 'ស្វែងរកលេខអាជ្ញាប័ណ្ណនៅលើគេហទំព័រនិយ័តករផ្ទាល់', 'សួរ Chat ជំនួយរបស់ Broker']),
  dict(q_en='Someone offers to trade your account for a guaranteed 20% a month. This is...', q_km='មានអ្នកស្នើ trade គណនីអ្នក ដោយធានាចំណេញ 20% ក្នុងមួយខែ។ នេះគឺ...',
       opts_en=['A good deal', 'A red flag: walk away', 'Normal for professionals'], opts_km=['ឱកាសល្អ', 'សញ្ញាគ្រោះថ្នាក់៖ ដើរចេញ', 'ធម្មតាសម្រាប់អ្នកជំនាញ']),
  dict(q_en='What is a good first test with a new broker?', q_km='តើការសាកល្បងដំបូងល្អជាមួយ Broker ថ្មីជាអ្វី?',
       opts_en=['Deposit your savings at once', 'Deposit a small amount and test a withdrawal', 'Take the biggest bonus'], opts_km=['ដាក់ប្រាក់សន្សំទាំងអស់ភ្លាម', 'ដាក់ប្រាក់តិចៗ ហើយសាកដកប្រាក់', 'យក Bonus ធំបំផុត']),
  dict(q_en='Before placing an order in MT5, what must always be set?', q_km='មុនដាក់ Order ក្នុង MT5 តើអ្វីដែលត្រូវកំណត់ជានិច្ច?',
       opts_en=['A stop loss', 'The biggest lot allowed', 'Nothing, set it later'], opts_km=['Stop loss', 'Lot ធំបំផុតដែលអនុញ្ញាត', 'គ្មានទេ ដាក់ពេលក្រោយ']),
 ], answers=[1, 1, 1, 0])

lesson(id='basics-mt5', chapter=2, ord=5, free=False, mins=7,
 title_en='Using MetaTrader 5', title_km='ការប្រើ MetaTrader 5',
 body_en='''MetaTrader 5 (MT5) is the platform most brokers use. It works on Windows, Mac, the web, Android and iPhone. Log in with the account number, password and **server name** your broker sends you.

![Placing an order in MT5](/academy/mt5-order.png)

## The main windows (computer)
- **Market Watch** (Ctrl+M): the list of symbols with bid and ask. Right-click → Symbols to add XAUUSD if it is missing.
- **Chart**: drag a symbol from Market Watch onto a chart. Change the timeframe with the buttons at the top.
- **Toolbox** (Ctrl+T): the **Trade** tab shows open positions and pending orders; **History** shows closed trades.

## Placing an order
- Press **F9** (or New Order), pick the symbol and the lot (Volume).
- Type: **Market Execution** opens now; **Pending Order** waits at your price (Buy Limit, Sell Limit, Buy Stop, Sell Stop).
- Fill in **Stop Loss** and **Take Profit** before you click Buy or Sell.
- On the phone: Quotes → tap the symbol → Trade, or the Trade tab → +.

## After the order opens
- Check the Trade tab: the SL and TP columns must show your prices.
- To change them, double-click the position (phone: long-press → Modify).
- To close, click the × at the end of the row (phone: long-press → Close).

> Turn off one-click trading until you are used to the platform: it opens trades without asking.''',
 body_km='''MetaTrader 5 (MT5) ជា Platform ដែល Broker ភាគច្រើនប្រើ។ វាដំណើរការលើ Windows, Mac, Web, Android និង iPhone។ ចូលដោយប្រើលេខគណនី ពាក្យសម្ងាត់ និង **ឈ្មោះ Server** ដែល Broker ផ្ញើឲ្យអ្នក។

![ដាក់ Order ក្នុង MT5](/academy/mt5-order-km.png)

## ផ្ទាំងសំខាន់ៗ (កុំព្យូទ័រ)
- **Market Watch** (Ctrl+M): បញ្ជី Symbol ជាមួយ Bid និង Ask។ ចុចស្តាំ → Symbols ដើម្បីបន្ថែម XAUUSD បើមិនទាន់មាន។
- **Chart**: អូស Symbol ពី Market Watch ដាក់លើ Chart។ ប្តូរ Timeframe ដោយប៊ូតុងខាងលើ។
- **Toolbox** (Ctrl+T): ផ្ទាំង **Trade** បង្ហាញ Position កំពុងបើក និង Pending order។ ផ្ទាំង **History** បង្ហាញ trade ដែលបានបិទ។

## ការដាក់ Order
- ចុច **F9** (ឬ New Order) ជ្រើស Symbol និង Lot (Volume)។
- ប្រភេទ៖ **Market Execution** បើកភ្លាម។ **Pending Order** រង់ចាំនៅតម្លៃរបស់អ្នក (Buy Limit, Sell Limit, Buy Stop, Sell Stop)។
- បំពេញ **Stop Loss** និង **Take Profit** មុនចុច Buy ឬ Sell។
- លើទូរស័ព្ទ៖ Quotes → ចុច Symbol → Trade ឬផ្ទាំង Trade → +។

## ក្រោយ Order បើក
- ពិនិត្យផ្ទាំង Trade៖ ជួរ SL និង TP ត្រូវបង្ហាញតម្លៃរបស់អ្នក។
- ដើម្បីកែ ចុចពីរដងលើ Position (ទូរស័ព្ទ៖ ចុចយូរ → Modify)។
- ដើម្បីបិទ ចុច × នៅចុងជួរ (ទូរស័ព្ទ៖ ចុចយូរ → Close)។

> បិទ One-click trading រហូតដល់អ្នកស៊ាំនឹង Platform៖ វាបើក trade ដោយមិនសួរ។''')

# ---------------------------------------------------------------- chapter 4
lesson(id='struct-indicators', chapter=4, ord=2, free=False, mins=7,
 title_en='RSI and ATR: two helpful indicators', title_km='RSI និង ATR៖ Indicator មានប្រយោជន៍ 2',
 body_en='''Indicators are calculated from past prices. They do not predict, but two of them help a lot: **RSI** for momentum and **ATR** for how far price usually moves.

![RSI and ATR](/academy/rsi-atr.png)

## RSI (Relative Strength Index)
- A line from 0 to 100, usually over 14 candles.
- Above **70** = overbought: price rose fast. Below **30** = oversold: price fell fast.
- In a strong uptrend RSI can stay above 70 for a long time. **Above 70 is not a sell signal by itself.**
- More useful: in an uptrend, a pullback that takes RSI down to 40–50 and turns up again often gives a buy at support.
- **Divergence**: price makes a higher high but RSI makes a lower high. Momentum is fading; be careful with new buys.

## ATR (Average True Range)
- The average size of a candle over the last 14 candles, in price. ATR 6 on gold M15 means a normal candle moves about $6.
- Use it to set a stop that is not too tight: for example **stop = 1.5 × ATR** beyond your level.
- When ATR jumps (news, session open), the market is faster: use a smaller lot.

## Keep it simple
One trend tool (a moving average), RSI and ATR are enough. Five indicators on one chart usually say the same thing five times.

> Indicators follow price. Use them to confirm your plan, never to replace it.''',
 body_km='''Indicator ត្រូវបានគណនាពីតម្លៃកន្លងមក។ វាមិនព្យាករទេ ប៉ុន្តែពីរក្នុងចំណោមវា ជួយបានច្រើន៖ **RSI** សម្រាប់កម្លាំង និង **ATR** សម្រាប់ថាតម្លៃជាធម្មតាដើរប៉ុន្មាន។

![RSI និង ATR](/academy/rsi-atr-km.png)

## RSI (Relative Strength Index)
- បន្ទាត់ពី 0 ដល់ 100 ជាធម្មតាគិតលើ 14 ទៀន។
- លើ **70** = Overbought៖ តម្លៃឡើងលឿន។ ក្រោម **30** = Oversold៖ តម្លៃធ្លាក់លឿន។
- ក្នុង Trend ឡើងខ្លាំង RSI អាចនៅលើ 70 យូរ។ **លើ 70 តែឯង មិនមែនជាសញ្ញា Sell ទេ។**
- មានប្រយោជន៍ជាង៖ ក្នុង Trend ឡើង ការត្រលប់ក្រោយដែលធ្វើឲ្យ RSI ចុះមក 40–50 ហើយបែរឡើងវិញ ច្រើនតែផ្តល់ឱកាស Buy នៅ Support។
- **Divergence**: តម្លៃបង្កើត High ខ្ពស់ជាង ប៉ុន្តែ RSI បង្កើត High ទាបជាង។ កម្លាំងកំពុងថយ ប្រយ័ត្នជាមួយ Buy ថ្មី។

## ATR (Average True Range)
- ទំហំជាមធ្យមនៃទៀនក្នុង 14 ទៀនចុងក្រោយ គិតជាតម្លៃ។ ATR 6 លើមាស M15 មានន័យថាទៀនធម្មតាដើរប្រហែល $6។
- ប្រើវាដើម្បីដាក់ Stop មិនឲ្យជិតពេក៖ ឧទាហរណ៍ **Stop = 1.5 × ATR** ហួសពីកម្រិតរបស់អ្នក។
- ពេល ATR លោតឡើង (ព័ត៌មាន ការបើកវគ្គ) ទីផ្សារដើរលឿនជាង៖ ប្រើ Lot តូចជាង។

## ធ្វើឲ្យសាមញ្ញ
ឧបករណ៍ Trend មួយ (Moving Average), RSI និង ATR គឺគ្រប់គ្រាន់ហើយ។ Indicator ប្រាំនៅលើ Chart តែមួយ ច្រើនតែប្រាប់រឿងដដែលប្រាំដង។

> Indicator ដើរតាមតម្លៃ។ ប្រើវាដើម្បីបញ្ជាក់ផែនការរបស់អ្នក កុំប្រើជំនួសវា។''',
 quiz=[
  dict(q_en='RSI is at 75 in a strong uptrend. What does that mean?', q_km='RSI នៅ 75 ក្នុង Trend ឡើងខ្លាំង។ តើវាមានន័យអ្វី?',
       opts_en=['Sell now, it must fall', 'Momentum is strong; it is not a sell signal by itself', 'The indicator is broken'],
       opts_km=['Sell ភ្លាម វាត្រូវតែធ្លាក់', 'កម្លាំងខ្លាំង៖ វាមិនមែនជាសញ្ញា Sell តែឯងទេ', 'Indicator ខូច']),
  dict(q_en='Gold M15 ATR is $6. A stop of 1.5 × ATR is about...', q_km='ATR មាស M15 គឺ $6។ Stop 1.5 × ATR គឺប្រហែល...',
       opts_en=['$1', '$9', '$60'], opts_km=['$1', '$9', '$60']),
  dict(q_en='Price makes a higher high but RSI makes a lower high. This is...', q_km='តម្លៃបង្កើត High ខ្ពស់ជាង ប៉ុន្តែ RSI បង្កើត High ទាបជាង។ នេះគឺ...',
       opts_en=['Divergence: momentum is fading', 'A guaranteed reversal', 'Oversold'], opts_km=['Divergence៖ កម្លាំងកំពុងថយ', 'ការបែរទិសដែលធានា', 'Oversold']),
 ], answers=[1, 1, 0])

# new order numbers for the existing lessons, so the new ones fit in
REORDER = {'found-2': 4, 'found-3': 7, 'basics-1': 2, 'basics-2': 3, 'basics-3': 4, 'basics-4': 6, 'struct-2': 3, 'struct-3': 4}

CH = {1: ('Foundations', None), 2: ('Trading basics: orders, costs and margin', None), 4: ('Market structure and A+ setups', None)}


def q(s): return "$q$" + s + "$q$"


def main():
    out = ['-- Academy: eight more foundation lessons (markets, pips and lots, candle patterns, timeframes, news, broker, MT5, RSI/ATR).',
           '-- Generated by tools/academy_lessons_more.py. Pictures: academy/*.png (tools/academy_diagrams3.py).', 'begin;']
    for i, o in REORDER.items():
        out.append(f"update public.course_lessons set ord = {o}, updated_at = now() where id = '{i}';")
    for L in LESSONS:
        quiz = ("'" + json.dumps(L['quiz'], ensure_ascii=False).replace("'", "''") + "'::jsonb") if L.get('quiz') else 'null'
        out.append(
            "insert into public.course_lessons (id, chapter, ord, chapter_en, chapter_km, title_en, title_km, mins, free, body_en, body_km, quiz, published, updated_at)\n"
            f"select {q(L['id'])}, {L['chapter']}, {L['ord']}, c.chapter_en, c.chapter_km, {q(L['title_en'])}, {q(L['title_km'])}, {L['mins']}, {str(L['free']).lower()},\n"
            f"  {q(L['body_en'])},\n  {q(L['body_km'])},\n  {quiz}, true, now()\n"
            f"from (select chapter_en, chapter_km from public.course_lessons where chapter = {L['chapter']} limit 1) c\n"
            "on conflict (id) do nothing;")
        if L.get('quiz'):
            assert len(L['answers']) == len(L['quiz'])
            for qq, a in zip(L['quiz'], L['answers']):
                assert 0 <= a < len(qq['opts_en']) and len(qq['opts_en']) == len(qq['opts_km'])
            out.append(f"insert into public.course_quiz_keys (lesson_id, answers) values ({q(L['id'])}, array{L['answers']}::int[]) on conflict (lesson_id) do update set answers = excluded.answers;")
    out.append('commit;')
    print('\n\n'.join(out))


if __name__ == '__main__':
    main()
