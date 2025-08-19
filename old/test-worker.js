// test-worker.js
console.log("テストワーカー: スクリプトが読み込まれ、実行されました。");

self.onmessage = (event) => {
    console.log(`テストワーカー: メインスレッドからメッセージ「${event.data}」を受信しました。`);
    self.postMessage("こんにちは！こちらテストワーカーです。");
};