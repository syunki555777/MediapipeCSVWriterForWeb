// ローカルのライブラリをインポートするように変更
import { PoseLandmarker, FilesetResolver } from "./mediapipe_wasm/tasks-vision@0.10.3.js";

// Workerが読み込まれたことを確認
console.log("Worker: スクリプトが読み込まれました。");

let poseLandmarker = null;
let csvRows = [];
let totalFrames = 0;
let processedFrames = 0;

// メインスレッドからのメッセージ受信処理 (変更なし)
self.onmessage = async (event) => {
    const { type, payload } = event.data;
    console.log(`Worker: メインスレッドからメッセージ '${type}' を受信しました。`);

    try {
        switch (type) {
            case 'INIT':
                await initializePoseLandmarker();
                self.postMessage({ type: 'INIT_DONE' });
                break;
            case 'START_PROCESSING':
                csvRows = [];
                totalFrames = payload.totalFrames;
                processedFrames = 0;
                break;
            case 'PROCESS_FRAME':
                detectPose(payload.frameBitmap, payload.timestampMs, payload.frameIndex, payload.width, payload.height);
                payload.frameBitmap.close();
                break;
            case 'FINISH_PROCESSING':
                self.postMessage({ type: 'ALL_FRAMES_PROCESSED' });
                generateCsv();
                break;
        }
    } catch (error) {
        console.error("Worker: エラーが発生しました。", error);
        self.postMessage({ type: 'ERROR', payload: { message: error.message } });
    }
};

// MediaPipe PoseLandmarkerの初期化 (パスを変更)
async function initializePoseLandmarker() {
    if (poseLandmarker) return;

    console.log("Worker: FilesetResolverの作成を開始します...");
    // ★★★ WASMファイルの場所をローカルパスに変更 ★★★
    const vision = await FilesetResolver.forVisionTasks("./mediapipe_wasm");
    console.log("Worker: FilesetResolverの作成が完了しました。");

    console.log("Worker: PoseLandmarkerの作成を開始します...");
    poseLandmarker = await PoseLandmarker.createFromOptions(vision, {
        baseOptions: {
            // ★★★ モデルファイルの場所をローカルパスに変更 ★★★
            modelAssetPath: `./models/pose_landmarker_heavy.task`,
            delegate: "CPU"
        },
        runningMode: "VIDEO",
        numPoses: 1
    });
    console.log("Worker: PoseLandmarkerの作成が完了しました。");
}

// detectPose 関数と generateCsv 関数は前回から変更ありません
// (省略)

function detectPose(frameBitmap, timestampMs, frameIndex, width, height) {
    if (!poseLandmarker) {
        console.error("Worker: PoseLandmarkerが初期化されていません。");
        return;
    }

    poseLandmarker.detectForVideo(frameBitmap, timestampMs, (result) => {
        let rowData = [frameIndex, timestampMs, width, height];

        if (result.landmarks && result.landmarks.length > 0) {
            const landmarks = result.landmarks[0];
            for (const lm of landmarks) {
                rowData.push(
                    lm.x.toFixed(6),
                    lm.y.toFixed(6),
                    lm.z.toFixed(6),
                    (lm.visibility != null ? lm.visibility : 0).toFixed(6)
                );
            }
        } else {
            rowData.push(...Array(33 * 4).fill(''));
        }

        csvRows[frameIndex] = rowData.join(',');
        processedFrames++;

        if (processedFrames % 5 === 0 || processedFrames === totalFrames) {
            self.postMessage({
                type: 'PROGRESS',
                payload: { processed: processedFrames, total: totalFrames }
            });
        }
    });
}

function generateCsv() {
    console.log("Worker: CSVファイルを生成します。");

    let header_landmarks = [];
    for (let i = 0; i < 33; i++) {
        header_landmarks.push(`x_${i}`, `y_${i}`, `z_${i}`, `vis_${i}`);
    }
    const csvHeader = `frame_idx,timestamp_ms,width,height,${header_landmarks.join(',')}`;

    const finalCsvRows = [];
    for (let i = 0; i < totalFrames; i++) {
        finalCsvRows.push(csvRows[i] || `${i},,,${Array(33 * 4).fill('').join(',')}`);
    }

    const csvContent = [csvHeader, ...finalCsvRows].join('\n');
    const csvBlob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });

    self.postMessage({ type: 'DONE', payload: { csvBlob } });
    console.log("Worker: CSV生成完了、メインスレッドに送信しました。");
}