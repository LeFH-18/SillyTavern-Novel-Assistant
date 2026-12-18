let nextRequest = 0;

export async function prepareQueue(store, kind, metadata, split, {restart = false, pause = 1500} = {}) {
    let batch = await store.queueInfo(kind);
    if (restart || !batch || JSON.stringify(batch.metadata) !== JSON.stringify(metadata)) {
        batch = {metadata,parts:split()};
        await store.resetQueue(kind,batch);
    }
    return {
        parts:batch.parts,
        async step(key, request) {
            const saved = await store.queueResult(kind,key);
            if (saved !== undefined) return saved;
            const delay = nextRequest - Date.now();
            if (pause && delay > 0) await new Promise(resolve=>setTimeout(resolve,delay));
            let result;
            try {
                result = await request();
            } finally {
                nextRequest = Date.now()+pause;
            }
            await store.saveQueueResult(kind,key,result);
            return result;
        },
    };
}

export function withQueueLock(scope, task) {
    const locks = globalThis.navigator?.locks;
    if (!locks) return task();
    return locks.request('text-to-lore-queue:'+scope,{ifAvailable:true},lock=>{
        if (!lock) throw Error('另一个酒馆标签页正在处理设定，请等它完成。');
        return task();
    });
}
