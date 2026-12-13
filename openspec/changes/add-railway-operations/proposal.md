# Proposal: add-railway-operations

## Why
补录 04681d8、6e23c9b、abcb84c、964560e 和 3faaea3。原订单与竞争提案没有完整约定途经站顺序、沿线找货、配车及即时开通，旧开局说明也与现状不符。

## What Changes
- 承接 implement-order-driven-core 与 add-ai-territory-contest。按铁路相邻关系扩张，购站即时生效，取代 abcb84c 的施工等待。
- 以 A* 的实际里程统一派车、经过站租费、跟随和交付，增加货源建议、固定线路、竞争强度和逐期现金账本。
- 承接 add-glanceable-decision-loop，按首单条件引导购买、接单和拼单。
- 普通开局取消 IP 定位，从东、南、西、北各推荐一座有首单货源的小站。允许换一批、搜索自选和按原调试链接开局。

## Impact
涉及 src/rail.js、game.js、territory.js、operations.js、map.js、ui.js 和 tutorial.js。此处记录上一轮基线，后续时间与固定线路续单规则见 update-daily-rail-simulation。
