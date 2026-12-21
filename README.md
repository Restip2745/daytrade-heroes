# 當沖群英 Daytrade Heroes

直向手機練習作。玩家先幫唯一的群取名（預設「當沖同學會」），加入之後才能開盤。第一版重播美股 IEX 歷史樣本，綠漲紅跌。主要操作是預測方向、買進、賣出、等待。

這不是真實下單，也不構成投資建議。

## 可玩流程

1. 第一次進入幫群組取名，可沿用預設名稱或改名。
2. 加入這個群。
3. 開始今日練習，看 IEX 樣本 K 線播放。
4. 突破、假突破、反轉、停滯時，角色以大型偏下切入反應，圖表留著，正在動的那一根保持可見。
5. 每段揭示後先猜方向，再選等待、買進或賣出。
6. 收盤強制平倉並結算。

群組成員：阿凱、林姐、小雨、老周、美琪、阿哲、娜娜、館長。娜娜只靠運氣做決定。對白裡的 `{groupName}` 會換成玩家取的群名。

## 本機執行

```bash
npm install
npm test
npm run dev
```

瀏覽器打開提示的網址。直向 390×844 最接近手機畫面。

## 素材來源

- 對白：`dialogue/`
- 角色與切入圖：`art/`
- IEX 樣本與管線：`data/`
- K 線演出規格：`presentation/` 與 `docs/presentation.md`

IEX 資料需保留這段出處：

> Data provided for free by IEX. By accessing or using IEX Historical Data, you agree to the IEX Historical Data Terms of Use.
