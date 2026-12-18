export function makeWorldBook(rules, template) {
    return {entries:Object.fromEntries(rules.map((rule,uid)=>[uid,{
        ...template,uid,comment:rule.title,content:rule.content,key:rule.keys,keysecondary:[],
        constant:rule.always,ignoreBudget:rule.always,selective:false,matchWholeWords:false,
        probability:100,useProbability:false,position:1,order:100,excludeRecursion:true,preventRecursion:true,
    }]))};
}

export async function publish(job, io, progress) {
    // Fixed unique filenames and a retained job allow retry after a partial write.
    if (!job.indexWritten) {
        progress('保存背景资料向量库…');
        await io.saveIndex(job.book,job.index);
        job.indexWritten = true;
    }
    if (!job.worldWritten) {
        progress('保存规则世界书…');
        await io.saveWorld(job.world,job.worldData);
        job.worldWritten = true;
    }
    job.avatars ??= [];
    for (const [index,card] of job.cards.entries()) {
        if (job.avatars[index]) continue;
        progress('创建角色卡 '+(index+1)+' / '+job.cards.length+' · '+card.name);
        job.avatars[index] = await io.createCard({card,world:job.world,book:job.book,id:job.id+'-'+(index+1)});
    }
    job.complete = true;
}
