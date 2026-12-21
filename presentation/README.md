# 演出原型

這是當沖群英的關卡分析與 K 棒演出原型。完整規格見 [`docs/presentation.md`](../docs/presentation.md)。

用瀏覽器開啟前，先在倉庫根目錄啟動靜態伺服器：

```bash
python3 -m http.server 4173
```

然後打開 `http://127.0.0.1:4173/presentation/`。

分析與對白測試：

```bash
node presentation/test-analyze.mjs
node presentation/test-dialogue.mjs
```

本模組只吃 OHLC 樣本，不改遊戲核心循環。標註僅供練習讀圖。
