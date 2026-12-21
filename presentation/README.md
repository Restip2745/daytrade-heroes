# 演出原型

這是當沖群英的關卡分析與 K 棒演出原型。完整規格見 [`docs/presentation.md`](../docs/presentation.md)。

用瀏覽器開啟前，先在倉庫根目錄啟動靜態伺服器：

```bash
python3 -m http.server 4173
```

然後打開 `http://127.0.0.1:4173/presentation/`。

原型預期這些美術檔在倉庫根目錄，但本 PR 不提交美術分支：

- `art/cutins/<id>-<reaction>.png`，`<id>` 為 `kai`、`lin`、`yu`、`zhou`、`mei`、`zhe`、`nana`、`guan`，`<reaction>` 為 `shout`、`tease`、`panic`、`luck`
- 切入畫布與最新 K 棒安全區對齊 `art/manifest.json`：540×960，安全區 x=400、y=0、width=140、height=520

沒有這些切入圖時，會退回 `art/portraits/<id>.png`，再不然用簡易剪影。

切入台詞的字型與授權見 [`fonts/README.md`](./fonts/README.md)。

分析與對白測試：

```bash
node presentation/test-analyze.mjs
node presentation/test-dialogue.mjs
```

本模組只吃 OHLC 樣本，不改遊戲核心循環。標註僅供練習讀圖。
