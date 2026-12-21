# 玩家簡易動態

透明動態 WebP，畫布 384×640。參數見 [`clips.json`](clips.json)。

這組動態是「關鍵姿勢＋位移」，不是逐幀作畫：

- `player-idle`：輕微呼吸起伏，循環
- `player-wait`：看盤起伏，循環
- `player-buy`：上衝後回彈，播一次
- `player-sell`：向後撤步，播一次
- `player-excite`：躍起落下，播一次
- `player-panic`：左右晃動，播一次

若引擎不吃動態 WebP，改播對應的 `art/poses/player-<pose>.png`，並用程式做同樣位移。
