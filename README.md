# SillyTavern Novel Assistant

**面向长篇小说创作的 SillyTavern 第三方扩展套件**

![SillyTavern](https://img.shields.io/badge/SillyTavern-Extensions-7354ae) ![JavaScript](https://img.shields.io/badge/JavaScript-ES_Modules-f7df1e) ![Node](https://img.shields.io/badge/Node.js-24-398653) ![RAG](https://img.shields.io/badge/RAG-Embedding-176a99)

[English](README.en.md) · [快速安装](#快速安装) · [试写教程](docs/installation.md) · [技术架构](docs/architecture.md) · [示例数据](examples/harbor.json) · [来源与许可](NOTICE.md)

在酒馆里整理角色和世界观、按剧情时间检索背景、控制叙事风格，并为日文正文追加中文译文。四个扩展可以按需安装，已有作品也可以只启用其中一个。

> [!IMPORTANT]
> 写作功能需要 [SillyTavern](https://github.com/SillyTavern/SillyTavern)。本仓库包含多个扩展，每个扩展各有一份 `manifest.json`。请按下方步骤手动安装，直接把整个仓库地址填入酒馆扩展安装器会找不到根目录清单。
>
[![Release](https://img.shields.io/github/v/release/LeFH-18/SillyTavern-Novel-Assistant?style=for-the-badge&color=brightgreen)](https://github.com/LeFH-18/SillyTavern-Novel-Assistant/releases/latest)
[![Downloads](https://img.shields.io/github/downloads/LeFH-18/SillyTavern-Novel-Assistant/total?style=for-the-badge&color=blue)](https://github.com/LeFH-18/SillyTavern-Novel-Assistant/releases)
[![Stars](https://img.shields.io/github/stars/LeFH-18/SillyTavern-Novel-Assistant?style=for-the-badge&color=yellow)](https://github.com/LeFH-18/SillyTavern-Novel-Assistant/stargazers)

## 快速安装

1. 在 GitHub 选择 **Code → Download ZIP**，解压后打开含有 `package.json` 的目录。
2. 打开 [extensions](extensions/)，将需要的插件文件夹原样复制到 `SillyTavern/public/scripts/extensions/third-party/`。升级前请备份旧版本，避免同时加载同一插件的多个副本。
3. 刷新酒馆并检查扩展是否启用。点击顶部日历设置当前年份，点击羽毛设置叙事风格。资料导入和翻译开关位于扩展设置中。

例如，年表清单应位于 `third-party/novel-timeline/manifest.json`。安装扩展无需在此仓库执行 npm 命令。

## 模块

| 扩展 | 版本 | 用途 |
| --- | --- | --- |
| [text-to-lore](extensions/text-to-lore/) | 3.1.0 | 按空行切片，整理角色卡、世界书、年表与可检索背景，支持本地检索和远程 Embedding |
| [novel-timeline](extensions/novel-timeline/) | 1.1.0 | 日历侧栏、当前年份、同年排序与连续进度、分层记忆、按原文扩写 |
| [sillytavern-story-preset](extensions/sillytavern-story-preset/) | 0.24.0 | 控制文风、叙事人称、目标篇幅和动态记忆 |
| [polish-rewrite](extensions/polish-rewrite/) | 2.7.0 | 日文写作后追加简体中文译文，支持作品专名词库、固定译名和手动翻译 |

只用年表时，数据按聊天保存。绑定作品库后，日历编辑库内共享事件，年份和勾选进度仍按聊天保存。两种模式的数据不会自动合并。

## 本次更新

- **年表 1.1.0 与向量库 3.1.0** 支持拖动滑块调整同年顺序。按顺序从第一项连续勾选，扩写时只能选择下一项。绑定同一作品的聊天共享顺序，各自保存进度。
- **翻译 2.7.0** 默认启用作品专名词库。同一浏览器中绑定相同作品的单聊与群聊共享译名。可填入 `星落城 => 星降りの城`，写作使用右侧日文，翻译还原左侧中文。候选词在本地提取，无需额外的模型请求。

## 从一个场景开始

**写到 2024 年，模型应该知道什么？** 在[雾港示例](examples/harbor.json)里，澪和遥已经成为搭档。两人正在取信，遥要到次年才离开。年表先过滤未发生的事件，再把搭档关系和取信原文交给模型。读者可以直接查看这一步的输入。

1. 在「小说设定整理与向量库」导入 [harbor.json](examples/harbor.json)，选择本地检索，核对预览后写入测试作品。
2. 打开示例角色聊天，确认日历显示作品名「雾港的第十三封信」。设置为 2024 年，选择取信事件扩写，保持该事件未勾选并保存。
3. 输入「从退潮后走下石阶开始，写到递出信为止」。在日历中查看最近一次年表注入，核对人物关系、原文和时间范围。

## 系统架构

```mermaid
flowchart TD
  A[作品设定] --> B[切片与整理]
  B --> C[角色卡与世界书]
  B --> D[背景检索]
  B --> E[事件年表]
  E --> F[年份过滤与分层选择]
  C --> G[酒馆写作上下文]
  D --> G
  F --> G
  H[写作预设] --> G
  G --> I[生成正文]
  I --> J[可选的日译中]
```

### 时间感知与检索增强生成（RAG）

时间过滤先于年表分层。往年事件和本年已勾选事件可以参与筛选。待核对、未来及正在扩写的事件不会作为既成事实进入年表。

| 资料 | 处理方式 |
| --- | --- |
| 【重要】 | 保留已发生事件的摘要 |
| 【关系】 | 同一组人物按时间保留最新关系 |
| 【身份】 | 学籍与其他身份分别保留最新记录 |
| 【普通】 | 按场景相关性及剩余预算选择 |
| 正在扩写的事件 | 单独提供作者原文，保留经过和顺序 |

例如，在年表编辑框中可按下列格式覆盖本地分类。

```text
2022 | 人物：澪 | 【重要】澪收到一封没有邮戳的信。
2023 | 人物：澪、遥 | 【关系】两人成为搭档。
2024 | 人物：澪、遥 | 两人取出第十三封信。
2025 | 人物：遥 | 【重要】遥离开雾港。
```

### 请求与成本

- **资料整理**按空行切片，串行处理并保存进度。配置 API 池后，遇到限流可切换接口，全部限流时等待一分钟再继续。
- **写作检索**支持本地匹配和远程 Embedding。均衡档普通事件最多 6 条、约 1400 字，背景最多 2 片、约 1000 字。更多配置见[检索预算](docs/architecture.md)。
- **双语输出**通常由同一模型完成一次写作和一次翻译。极简翻译不做额外校对。自动记忆更新默认关闭，其他扩展、重试和可选压缩仍可能产生额外请求。

## 在本地查看提示词

安装 Node.js 24 后，在仓库根目录运行以下命令。无需模型密钥、SillyTavern 或额外 npm 包。

```bash
npm run demo
npm test
```

演示输出应包含「没有邮戳」「两人成为搭档」和「没有拆开就把它递给遥」，不包含「遥离开雾港」。测试覆盖时间过滤、资料导入、检索、重试、翻译处理和预设迁移。

[自动化测试配置](.github/workflows/test.yml)使用 Node.js 24。测试覆盖本地函数与模拟接口，实际模型表现和浏览器界面请按[安装与试写](docs/installation.md)验证。

## 使用边界

- 年表使用关键词和人工标记。其他插件、旧聊天、角色卡仍可能包含未来信息。写作前可查看最近一次年表注入。
- 常驻摘要和扩写原文单独占用上下文。普通事件有条数与字数预算。
- 使用在线整理、向量化或翻译时，相关内容会发给所选接口。请先用示例测试，勿提交密钥、真实聊天或个人数据库。

本仓库为集成项目，保留各模块的作者信息。发布和再使用前请阅读[来源与许可](NOTICE.md)。
