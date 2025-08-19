// DOM要素を取得
const videoUpload = document.getElementById('video-upload');
const startButton = document.getElementById('start-button');
const progressArea = document.getElementById('progress-area');
const progressBar = document.getElementById('progress-bar');
const progressText = document.getElementById('progress-text');
const resultArea = document.getElementById('result-area');
const downloadCsvLink = document.getElementById('download-csv');

let videoFile = null;
let poseWorker = null;

// ファイルが選択されたときの処理
videoUpload.addEventListener('change', (event) => {
    videoFile = event.target.files[0];
    if (videoFile) {
        startButton.disabled = false;
        resultArea.classList.add('hidden');
        progressArea.classList.add('hidden');
    } else {
        startButton.disabled = true;
    }
});

// 処理開始ボタンがクリックされたときの処理
startButton.addEventListener('click', async () => {
    if (!videoFile) return;

    console.log('処理を開始します。');

    // UIを処理中状態に更新
    startButton.disabled = true;
    progressArea.classList.remove('hidden');
    resultArea.classList.add('hidden');
    progressText.textContent = '動画の読み込み準備中...';
    progressBar.value = 0;

    // Web Workerを初期化
    if (!poseWorker) {
        console.log('Web Workerを初期化します。');
        poseWorker = new Worker('pose-worker.js', { type: 'module' });
        poseWorker.onmessage = handleWorkerMessage;
    }

    // Workerに初期化を指示
    console.log('Workerに初期化メッセージを送信します。');
    poseWorker.postMessage({ type: 'INIT' });

    // 動画をフレームごとに処理
    await processVideoFrameByFrame(videoFile);
});

// Workerからのメッセージを処理
function handleWorkerMessage(event) {
    const { type, payload } = event.data;
    console.log('Workerからのメッセージを受信:', type, payload);

    switch (type) {
        case 'INIT_DONE':
            console.log('Workerの初期化が完了しました。');
            break;
        case 'PROGRESS':
            const { processed, total } = payload;
            const percentage = total > 0 ? (processed / total) * 100 : 0;
            progressBar.value = percentage;
            progressText.textContent = `フレーム処理中: ${processed} / ${total}`;
            break;
        case 'ALL_FRAMES_PROCESSED':
            progressText.textContent = 'CSVファイルを生成中...';
            break;
        case 'DONE':
            progressText.textContent = '処理完了！';
            progressBar.value = 100;

            const csvBlob = payload.csvBlob;
            const csvUrl = URL.createObjectURL(csvBlob);
            downloadCsvLink.href = csvUrl;

            const baseName = videoFile.name.split('.').slice(0, -1).join('.');
            downloadCsvLink.download = `${baseName}_pose_wide.csv`;

            resultArea.classList.remove('hidden');
            startButton.disabled = false;
            break;
        case 'ERROR':
            progressText.textContent = `エラー: ${payload.message}`;
            console.error(payload.message);
            startButton.disabled = false;
            break;
    }
}

// 動画を1フレームずつ処理する関数
async function processVideoFrameByFrame(file) {
    const videoURL = URL.createObjectURL(file);
    const video = document.createElement('video');
    video.src = videoURL;

    video.onloadedmetadata = async () => {
        console.log('動画のメタデータを読み込みました。');
        // iOS SafariではseekToNextFrameが使えないため、currentTimeで制御
        video.muted = true; // 自動再生のためにミュートが必要

        // フレームレートを取得 (MP4動画から正確に取得するのは難しいため、暫定的な方法)
        // より正確なライブラリ(mp4box.jsなど)の導入は次のステップで検討します
        const FRAME_RATE = 30; // 30fpsと仮定
        const duration = video.duration;
        const totalFrames = Math.floor(duration * FRAME_RATE);
        const interval = 1 / FRAME_RATE;

        console.log(`動画情報: 長さ=${duration.toFixed(2)}s, 推定総フレーム数=${totalFrames}`);
        progressText.textContent = 'フレームの処理を開始します...';

        poseWorker.postMessage({ type: 'START_PROCESSING', payload: { totalFrames } });

        for (let i = 0; i < totalFrames; i++) {
            video.currentTime = i * interval;
            await new Promise(resolve => video.onseeked = resolve);

            const frameBitmap = await createImageBitmap(video);
            const timestampMs = video.currentTime * 1000;

            // Workerにフレーム画像データを送信 (所有権も移譲)
            poseWorker.postMessage({
                type: 'PROCESS_FRAME',
                payload: { frameBitmap, timestampMs, frameIndex: i, width: video.videoWidth, height: video.videoHeight }
            }, [frameBitmap]);
        }

        console.log('全フレームの送信が完了しました。');
        poseWorker.postMessage({ type: 'FINISH_PROCESSING' });
        URL.revokeObjectURL(videoURL);
    };

    video.onerror = () => {
        console.error("動画ファイルの読み込みに失敗しました。");
        progressText.textContent = 'エラー: 動画ファイルの読み込みに失敗しました。';
        startButton.disabled = false;
    };
}