# 发布到 GitHub

## 网页上传

解压到空目录，打开它，选中里面的文件和文件夹。请直接上传这些内容，保留原目录关系。提交前确认 README.md、README.en.md、package.json 与 extensions、docs 同级。不要将 ZIP 或外层目录作为仓库唯一内容。

如果已存在旧版仓库，先备份自己的改动。原有同名嵌套目录需要单独清理。网页上传后请核对 .gitignore 和 .github/workflows/test.yml，缺失时使用 Git 上传。工作流必须放在仓库根目录下的 .github/workflows 中。

## 仓库简介与标签

在仓库 About 区域手动填写，上传文件不会更新这些字段。

**Description**

A modular SillyTavern extension suite for AI-assisted novel writing, featuring RAG, timeline-aware memory, narrative controls and Japanese-to-Chinese translation.

**Topics**

```text
sillytavern sillytavern-extension javascript llm rag embeddings vector-search context-engineering ai-writing novel-writing machine-translation
```

## 使用 Git 首次提交到空仓库

先查看 [来源与许可](../NOTICE.md)，确认发布范围。若仍需核对，先保留在本地。检查 Git 用户名和提交邮箱，确保愿意在提交记录中展示它们。

在 GitHub 创建空仓库 SillyTavern-Novel-Assistant，先不要额外生成 README、许可证或忽略文件。解压项目，进入包含 README.md 与 package.json 的目录。将下面的 YOUR_USERNAME 替换为实际用户名。

```bash
npm test
git init -b main
git add .
git status --short
```

检查暂存列表，应含 .github/workflows/test.yml、.gitignore、docs、examples、extensions 和 scripts。若出现密钥或个人资料，先移出并重新检查。确认后执行以下命令。

```bash
git commit -m "Integrate timeline-aware retrieval, story presets and bilingual writing"
git remote add origin https://github.com/YOUR_USERNAME/SillyTavern-Novel-Assistant.git
git push -u origin main
```

上传后检查主页能否显示架构图，在 Actions 中查看 Extension tests。网页拖放时请确认隐藏文件没有漏传。
