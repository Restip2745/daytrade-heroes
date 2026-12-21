# 當沖群英美術資產

原創 2D 動漫角色、頭像、關鍵姿勢、簡易動態，以及疊在圖表上的大型切入反應。方向說明見 [`docs/art-direction.md`](../docs/art-direction.md)。

v1 成員鍵與對話名單相同：`kai` 阿凱、`lin` 林姐、`yu` 小雨、`zhou` 老周、`mei` 美琪、`zhe` 阿哲、`nana` 娜娜、`guan` 老師。玩家鍵是 `player`。娜娜是運氣交易者。老師是投資顧問老師。

群組名稱由玩家自訂。角色圖、識別證、主視覺都不印群名。

## 給程式的入口

- 總表：[`manifest.json`](manifest.json)
- 角色：[`characters.json`](characters.json)
- 色票：[`palette.json`](palette.json)
- 動態：[`motion/clips.json`](motion/clips.json)
- 本機預覽：用瀏覽器打開 [`preview.html`](preview.html)

頭像、立繪、姿勢、切入圖是透明 PNG。動態是透明 WebP。主視覺與角色列是 JPEG。

盤中反應用 `art/cutins/<id>-<reaction>.png`，反應鍵是 `shout`、`tease`、`panic`、`luck`。直式畫面裡切入圖放在下方，放大並持續變動的即時 K 棒要能在上方或旁邊看見。其他 K 棒可以被蓋住。

台灣盤面：上漲／買進用紅，下跌／賣出用綠。角色圖本身不含行情數字。
