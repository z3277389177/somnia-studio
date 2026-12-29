# muse-video-2.0 生视频参数参考

本文档是 **Seedance 2.x 参数方法论在 Somnia Studio 现行视频模型上的对照表**。实际出视频走本项目自有链路：画布 `video` 节点 / `tapcanvas_video_generate_to_canvas`（一键成片走 `tapcanvas_equipped_workflow_run`）→ Muse 号池的视频模型（`muse-video` / `muse-video-2.0`）。**不直连外部 API、不需要任何外部 API key、不要 curl 外部端点。** 模型键只用号池目录返回的精确 request-model；最终参数由服务端 `generationContract` 冻结，本表只供写 prompt 时对齐能力边界。

## 三种模式

| 模式 | 用法 | 输入 |
|---|---|---|
| 文生视频 | 只凭描述出视频 | prompt |
| 图生视频 | 从 1 张图动起来（首帧） | prompt + 1 张图 |
| 参考生视频 | 多图参考（身份/场景/道具/风格锁定） | prompt + 0–4 张图，用自然语言按编号引用 |

首尾帧插值、视频续写、视频编辑、参考视频/音频输入在现行模型上**不存在**，不要在 prompt 或工具入参里尝试。

## 参数

| 参数 | 类型 | 取值 | 说明 |
|---|---|---|---|
| `prompt` | string | 必填 | 运动意图描述，支持中英文。**写运动方向与物理后果，按 Timeline 分拍铺开**，密度与时长守恒，不设字数上下限。 |
| `duration` | integer | `4` `5` `6` `8` `10` `12` `15` `20` `30` | 时长（秒）。单段越短累积畸变越少；项目口径单拍 ≤3s（台词拍除外）、单条 clip ≤15s。 |
| `size` | string | `21:9` `16:9` `4:3` `1:1` `3:4` `9:16` | 画幅。竖屏用 `9:16` / `3:4`。 |
| `resolution` | string | `720p` | 分辨率，当前唯一档位。 |
| `reference_images` | integer | 0–4 | 参考图数量上限。引用只传 `nodeId` / `assetId`，不传 URL。 |

原生音频默认开启：人声、音效、BGM 随画面同步生成，无需额外参数。

### 画幅像素（720p）

| 画幅 | 像素 |
|:---:|:---:|
| 21:9 | 1470x630 |
| 16:9 | 1280x720 |
| 4:3 | 1112x834 |
| 1:1 | 960x960 |
| 3:4 | 834x1112 |
| 9:16 | 720x1280 |

## 参考图角色（每张图只给一个主角色）

| 角色 | 用法 | 必须声明「不迁移」的部分 |
|---|---|---|
| identity | 锁人物身份（身份板**派生单图**：大头照+全身照） | 不迁移构图、姿势、背景 |
| product | 锁产品外观 `keep the product appearance completely unchanged, camera movement only, no rotation` | 不迁移摆放角度以外的任何形变 |
| environment | 锁场景/空间 | 不迁移场景里的人物 |
| style | 锁画风/调色 | 不迁移画面内容 |
| first frame | 图生视频的起幅 | — |

参考图宁少勿多（2 张干净锚点 > 6 张杂图）；**禁三视图整图直接喂视频**（ID 漂移/双胞胎风险）；整章母板、通用设计板、四格以上分镜板和站位图禁止进入视频。

## 写 prompt 的方法论

- **Timeline 分拍**：用显式时间戳把运动分布到整条片（叙事档 5s 三拍、10s 六拍；打斗档逐秒密拍），拍长随动作自然分布、禁机械等分。
- **每拍一个主要动作动词**，主体运动与镜头运动分开写，镜头每拍只用一个主运镜（push-in/dolly、pull-out、pan、tracking、orbit、aerial、handheld、fixed）。
- **撞击写物理与后果**：方向、距离、受力形变、破坏结果；「后果余波」必写（反震、趔趄、尘浪、碎屑）。
- **动作-情绪联动**：发力/受击瞬间同步写表情变化；二级运动（头发/衣料/尘土/火星）必写。
- **身份锚点放 prompt 最前 20–30 词**，点名独特特征，并显式负向 `no missing markings, no mirrored features, no identity drift`。
- **图生视频**：源图已给外观，prompt 只写运动/运镜/光，不重述外观。
- **负向必加**：`avoid jitter, avoid bent limbs, avoid temporal flicker, no identity drift`。
- **动作模板**：

```
N秒，16:9。[环境一句 + 角色锚点一句]。
[0s] 景别：主体【一个动作】。镜头：一个主运镜。氛围。
[3s] 主体【下一个动作，含撞击物理与后果】。镜头：运镜。
[6s] 景别：主体【反应/反震】。镜头：运镜（只有用户允许时才可时间强调）。
[8s] 收拍/开放动作（只有用户或父任务明确要求收束时才允许定格）。
对白：@角色（情绪）：「台词」口型同步。 SFX：动作同步音效。
拒绝：BGM/背景音乐；文字字幕/水印/随机汉字；jitter/bent limbs/temporal flicker；identity drift。
```

## 任务与错误处理（本项目链路）

- 提交后用 `tapcanvas_video_reconcile` 回读节点状态；`awaiting_receipt_confirmation` 表示等待确认，不得声称正在生成或已完成。
- 模型键不在号池目录 → `muse_pool_model_disabled`：改用目录返回的精确 request-model，不要换上游变体名硬试。
- 图片引用已删除节点 → `agents_tool_image_reference_deprecated`：让用户在画布重新生成/选定，禁止换同名资产或 URL 变体绕过。
- 失败节点重试只在 `tapcanvas_video_retry` 出现在本轮工具列表时使用；否则如实告知用户在画布手动重试，不要改用 `tapcanvas_video_generate_to_canvas` 重复提交付费任务。
- 查询失败不等于生成失败；理解/生成均为付费操作，不要无依据重复提交。
