# 科研候选工作追踪

更新于 2026-12-07 13:33（北京时间）。在图下按候选名称可查提案依据、同条件实验和复审。实线表示已有记录的接续，虚线表示待验证的分支或原先设定的触发条件。 [研究计划](../../research_plan.md) · [低信噪比口令专题](../low_snr_streaming_kws/README.md)

**图例**　蓝底标记未收口项，紫底粗边标记仍未收口的关键候选及其关键复验，橙底标记已收口的关键候选，青底标记影响后续设计的实测证据。每次更新状态时同步更新节点配色，具体阶段和复议条件见节点文字。

```mermaid
flowchart LR
  pending["未收口 · 蓝底"]:::open
  pendingPriority["关键候选未收口 · 紫底粗边"]:::keyOpen
  priority["关键候选已收口 · 橙底"]:::key
  finding["关键实测证据 · 青底"]:::evidence
  defaultStatus["普通已收口或附带对照未触发 · 默认样式"]
  pending ~~~ pendingPriority ~~~ priority ~~~ finding ~~~ defaultStatus
  classDef open fill:#dbeafe,stroke:#2563eb,color:#172554,stroke-width:2px
  classDef key fill:#ffedd5,stroke:#c2410c,color:#431407,stroke-width:2px
  classDef keyOpen fill:#ede9fe,stroke:#6d28d9,color:#2e1065,stroke-width:4px
  classDef evidence fill:#ccfbf1,stroke:#0f766e,color:#134e4a,stroke-width:2px
```

## 低信噪比实时英语口令识别

- [三词 −10 dB 的候选](#三词-10-db-从失配诊断到流式训练)
- [十词 −5 dB 的候选](#十词-5-db-从按时发报到真词排序)
- [跨领域预研与附带验证](#跨领域预研与附带验证)

**跨候选结论。** 十词同流中，真实背景降低 10 dB 后，正确口令在确定词尾窗居首从 107 增至 153/207，正常锁阈的按时命中从 1 降至 0。给出本次发音的参考窗、保留无口令流并重锁阈值，命中为 30 对 67/207，严格未匹配为 3 对 1 次。同词等宽错配窗均零命中。声学证据恢复与低误报下按时发报是两个需要分别验证的环节。参考窗干预利用了分轨与词尾真值。 [Astra max 跨候选复审](../low_snr_streaming_kws/cross_candidate_scientific_audit_astra_max_20261205.md)

**仍值得追踪的实测线索。** 三词 −10 dB 全频背景检索相对同容量时间中位数，在逐背景留一锁阈下命中 139 对 122/541，误触 23 对 26/4,328。净增 17 条中 `stop` 占 15 条。同批候选的特定频带在共同适应、事后相同误触数时与全频打平。全频线索保留到有实际召回的独立连续流验证。首次收口时漏排了能复用权重的适应对齐回放，次日补做耗时 3 分 17 秒。 [逐背景复算](../../coding/sgmse/experiments/imkws_minus10_background_retrieval_20261203/experiment_report.md#逐一留出背景来源的阈值复算) · [Astra max 流程审计](../low_snr_streaming_kws/candidate_advancement_execution_audit_astra_max_20261205.md)

12 月 5 日 22:41（北京时间）补算了相同训练混音、步数和作者适应下的普通续训对照。候选和普通续训在事后均取 20 次开发误触时，仍命中 139 对 126/541。净增 13 条中有 12 条为 `stop`，另两个词合计净增 1 条。逐一排除十段背景中的任意一段，净增仍为 8 至 15 条。后续跨词验证应单列 `stop` 和其余词。 [逐条复算及原锁点](../../coding/sgmse/experiments/imkws_minus10_background_retrieval_20261203/experiment_report.md#各组共用作者测试时适应的补测)

### 三词 −10 dB 从失配诊断到流式训练

```mermaid
flowchart TD
  origin["12-03 · ImKWS 同输入错例"] --> cond["逐条条件统计插值 · 固定配方收口"]
  cond --> order["词内有序配对 · 收口"]
  order --> cov["跨系数误差相关性 · 收口"]
  cov --> retrieval["窗内背景帧检索 · 同开发集领先 ImKWS 发布版"]
  retrieval --> matched["12-04 · 同续训曝光与同作者适应补测"]
  matched --> retrieval_decision["排除待估频带配方未晋级 · 等误触与全频检索同为 139/541"]
  matched --> retrieval_gain["整套方法保留开发收益 · 比同适应普通续训多中 13/541"]
  retrieval_gain --> retrieval_full["关键候选 · 全频背景检索 · 保留有条件复议 · 开发集事后等误触 20 次 · 139 对 121/541"]
  retrieval_full --> retrieval_source_lock["逐一留出背景锁阈 · 命中 139 对 122/541 · 误触 23 对 26/4,328"]
  retrieval_full --> retrieval_public_dev["关键复验 · GSC v2 与 ESC-50 四分类 · DEV 首选未晋级 · CAL 锁阈全频 945/2225 · ImKWS 816/2225"]:::evidence
  retrieval_public_dev --> retrieval_independent_four_arm["首轮独立三词片段复验 · 全频 48.87% · 同容量 48.52% · 普通续训 49.07% · 发布版 45.53% · 五项预设判据通过两项"]:::key
  click retrieval_independent_four_arm "../../coding/sgmse/experiments/imkws_fullband_independent_replay_20261206/experiment_report.md"
  retrieval_independent_four_arm --> retrieval_independent_panel2["第二轮独立片段复验 · 216 位新说话人 · 20 个新背景原件 · 宏 F1 全频 59.99% · 中位数 60.06% · ImKWS 60.78% · 双复审结束原配方独立晋级"]:::key
  click retrieval_independent_panel2 "../../coding/sgmse/experiments/imkws_fullband_independent_replay_panel2_20261207/experiment_report.md"
  retrieval_public_dev --> retrieval_random_reference["机制对照 · 随机八帧 · 全频 133 对 136/541 · 误触 16 对 19/4328 · 无适应配方未过机制门槛 · 双复审确认"]:::key
  retrieval_random_reference --> retrieval_random_public["机制补测 · 全频 945 对随机 930/2225 · 误报 975 对 937/17775 · 精确选帧未过门槛 · 双复审结束该归因主张"]:::key
  click retrieval_random_public "../../coding/sgmse/experiments/imkws_public_matched_random_reference_20261206/experiment_report.md"
  retrieval_public_dev --> retrieval_background_pair["副候选 · 同发音跨背景配对拒识 · DEV 宏 F1 57.94% → 53.31% · 同误报全区间落后 · 固定配方结束"]:::key
  click retrieval_background_pair "../../coding/sgmse/experiments/imkws_clip_background_pair_20261206/experiment_report.md#双复审决定"
  retrieval_background_pair --> retrieval_background_score["副候选 · 同窗背景分数校正逐词拒识 · TRAIN 选零强度 · 双复审结束固定配方"]:::key
  click retrieval_background_score "../../coding/sgmse/experiments/imkws_clip_background_score_20261206/experiment_report.md"
  retrieval_public_dev --> retrieval_paired_snr_word["副候选 · 同次 0 dB 发音监督辨词 · 观察到 +35/2225 条选词余量 · 单输入方案双复核 · 开发净增 1 条 · 双复审结束固定配方"]:::key
  click retrieval_paired_snr_word "../low_snr_streaming_kws/paired_snr_word_result_sol_max_20261206.md"
  retrieval_public_dev --> retrieval_runner_up_margin["副候选 · 前两名口令分差拒识 · TRAIN 留出同误报 40/600 · 259 对 263/360 · 固定配方经双复审结束"]:::evidence
  click retrieval_runner_up_margin "../low_snr_streaming_kws/runner_up_margin_train_screen_20261207.md"
  retrieval_runner_up_margin --> retrieval_paired_snr_rejection_info["同次 0 dB 拒识诊断 · 固定 −10 dB 提名 · TRAIN 留出同误报 40/600 · 全频命中 302 对 263/360 · 双复审"]:::evidence
  click retrieval_paired_snr_rejection_info "../../coding/sgmse/experiments/imkws_paired_snr_rejection_information_20261207/run01/experiment_report.md"
  retrieval_paired_snr_rejection_info --> retrieval_paired_snr_rejection_fit["关键副候选 · 同次 0 dB 蒸馏拒识 · 99 参数 · 全频同误报命中 259 对原分差 263/360 · 双复审结束固定配方"]:::key
  click retrieval_paired_snr_rejection_fit "../../coding/sgmse/experiments/imkws_paired_snr_rejection_fit_20261207/run01/experiment_report.md"
  retrieval_paired_snr_rejection_fit --> retrieval_ordinary_word_identity["副方法 · 训练时保留普通词身份 · 来源留出等误报命中 255 对原分差 263/360 · 留词 259 对 264/360 · 双复审结束固定配方"]:::evidence
  click retrieval_ordinary_word_identity "../../coding/sgmse/experiments/imkws_ordinary_word_identity_20261207/run01/experiment_report.md"
  retrieval_ordinary_word_identity --> retrieval_temporal_rejection["时序拒识 · 等误报 40/600 时与原分差均为 263/360 · 双复审结束固定配方"]:::evidence
  click retrieval_temporal_rejection "../../coding/sgmse/experiments/imkws_threeword_temporal_rejection_20261207/run01/experiment_report.md"
  retrieval_temporal_rejection --> retrieval_fixed_nomination_fusion["固定提名等权融合 · DEV 等误报 42 点均落后全频 · 双复审结束固定配方"]:::evidence
  click retrieval_fixed_nomination_fusion "../../coding/sgmse/experiments/imkws_clip_fixed_nomination_fusion_20261207/run01/experiment_report.md"
  retrieval_fixed_nomination_fusion --> retrieval_aligned_teacher["副候选 · 同次 0 dB 逐帧监督 Mel 掩码 · DEV 59.907% · 比匹配续训 +0.236 点 · 双复审结束固定配方"]
  click retrieval_aligned_teacher "../low_snr_streaming_kws/threeword_aligned_teacher_20261207.md"
  retrieval_aligned_teacher --> retrieval_matched_continuation["主候选 · 原损失全频掩码续训 · DEV 59.671% · 比匹配中位数 +1.232 点"]:::keyOpen
  retrieval_matched_continuation --> retrieval_correct_nomination_rejections["公开 DEV 错例 · 675/1,187 条漏检已选对词 · 两种前端共同拒识 587 条"]:::evidence
  click retrieval_correct_nomination_rejections "../low_snr_streaming_kws/threeword_wordwise_calibration_20261207.md#公开-dev-的漏检构成"
  retrieval_correct_nomination_rejections --> retrieval_wave_periodicity["副候选 · 原混音周期性与词分差对齐 · TRAIN 同误报 40/600 命中 270/360 · 持平原分差及错位对照"]:::evidence
  click retrieval_wave_periodicity "../low_snr_streaming_kws/threeword_within_word_design_sol_max_20261207.md"
  retrieval_correct_nomination_rejections --> retrieval_fine_spectrum["副候选 · 同帧细频谱变化 · TRAIN 同误报 40/600 命中 267、266 对原分差 270/360 · 这次拟合未触发"]
  click retrieval_fine_spectrum "../low_snr_streaming_kws/threeword_acoustic_evidence_design_sol_max_20261207.md"
  retrieval_correct_nomination_rejections --> retrieval_ds_verification["副方法诊断 · DS-KWS 固定等权音素核验 · 等误报 278 对 278/360 · 双复审结束"]
  click retrieval_ds_verification "../../coding/sgmse/experiments/imkws_threeword_ds_verification_20261207/experiment_report.md"
  retrieval_ds_verification --> retrieval_ds_blank_fit["副候选 · 分开学习音素分差和空转录惩罚 · 等误报 274 对 278/360 · 双复审结束"]
  click retrieval_ds_blank_fit "../../coding/sgmse/experiments/imkws_threeword_ds_blank_fit_20261207/experiment_report.md"
  retrieval_public_dev --> retrieval_reference_speech["主候选完善 · 背景参考帧语音残留下降 · 双复审结束二选一配方"]
  click retrieval_reference_speech "../low_snr_streaming_kws/threeword_reference_speech_result_sol_max_20261207.md"
  retrieval_reference_speech --> retrieval_fixed_neighbor_noise["机制诊断 · 固定原八帧并替换真噪声 · 等误报命中 281 对 278/360 · 双复审结束固定配方"]:::evidence
  click retrieval_fixed_neighbor_noise "../../coding/sgmse/experiments/imkws_threeword_fixed_neighbor_noise_20261207/run01/experiment_report.md"
  retrieval_matched_continuation --> retrieval_activity_pooling["副候选 · 发音时段加权池化 · 全频同位与均匀均命中 1,038/2,225 · 双复审结束固定配方"]:::key
  retrieval_activity_pooling --> retrieval_mixture_pooling["副候选线索 · 混音包络池化 · 全频宏 F1 增量 0.363 点 · 从归档四组复算交互区间跨零 · 保留"]:::open
  click retrieval_mixture_pooling "../../coding/sgmse/experiments/imkws_clip_activity_pooling_20261207/run01/experiment_report.md#混音包络与全频检索的交互复算"
  click retrieval_activity_pooling "../../coding/sgmse/experiments/imkws_clip_activity_pooling_20261207/run01/experiment_report.md"
  retrieval_correct_nomination_rejections --> retrieval_cross_noise_weighting["副候选 · 同次发音跨背景选样加权 · 26 对 · 真配对 60.62%，普通续训 60.76% · 双复审结束固定配方"]:::key
  click retrieval_cross_noise_weighting "../../coding/sgmse/experiments/imkws_clip_cross_noise_weighting_20261207/run01/experiment_report.md"
  retrieval_cross_noise_weighting --> retrieval_ordinary_historical["主候选补测 · 新全频较上一版宏 F1 一升两降 · 相对 ImKWS 发布版三块均高 · 双复审完成"]:::key
  click retrieval_ordinary_historical "../../coding/sgmse/experiments/imkws_fullband_ordinary_historical_20261207/run01/experiment_report.md"
  retrieval_cross_noise_weighting --> retrieval_fullband_360["当前公开开发主候选 · 全频第 360 步 · 宏 F1 60.76%，同容量中位数 58.86% · 已用 DEV"]:::keyOpen
  click retrieval_fullband_360 "../../coding/sgmse/experiments/imkws_clip_cross_noise_weighting_20261207/run01/experiment_report.md"
  retrieval_fullband_360 --> retrieval_equal_alarm_177["双库 177 次等误报 · 对中位数命中 +23／−14 · 主判据均未过 · 双复核结束本次独立晋级"]:::key
  click retrieval_equal_alarm_177 "工作简报_20261207_1818_三词低误报双库同容量对照.md"
  retrieval_fullband_360 --> retrieval_official_test["独立评估 · 官方 TEST 七组已出分 · 第 360 步原生宏 F1 54.91% 对发布版 54.91% · Sol max 复核完成"]:::key
  click retrieval_official_test "工作简报_20261207_1431_三词官方TEST首次评估.md"
  retrieval_fullband_360 --> retrieval_auxiliary_mask_ablation["机制消融 · 分轨功率监督 · DEV 锁阈宏 F1 60.76% 对 59.08% · +65 命中，−1 误报 · Sol max 复核完成，Astra 贡献复审完成"]:::keyOpen
  click retrieval_auxiliary_mask_ablation "../../coding/sgmse/experiments/imkws_threeword_mask_auxiliary_20261207/run01/experiment_report.md"
  retrieval_auxiliary_mask_ablation --> retrieval_aux_shift["分轨 BCE · 错位仍有锁阈收益 · 精确对齐增量未过线 · 双复核完成，保留训练组件"]:::key
  click retrieval_aux_shift "工作简报_20261207_1626_三词分轨监督时间移位.md"
  retrieval_fullband_360 --> retrieval_table1_bridge["外部主对照 · ESC-50 锁阈领先 7.16／8.23 宏 F1 点 · MS-SNSD −10 dB 双复核 · 锁阈 +7.45 点、+263 命中、+159 误报 · 高 SNR 续测中"]:::keyOpen
  click retrieval_table1_bridge "工作简报_20261207_1614_三词外部八系统同波形对照.md"
  retrieval_fullband_360 --> retrieval_phase_prediction["复谱相位对应 · 逐带功率前端 · 同位与幅度各中 1,082 · 两项门槛未过 · 双复核结束固定配方"]:::key
  click retrieval_phase_prediction "工作简报_20261207_1828_三词复谱相位短训.md"
  retrieval_fullband_360 --> retrieval_cross_band_order["跨频带相反边沿次序 · TRAIN 留出等误报 · 次序 447 对原分差 462/720 · 双复核结束固定配方"]:::key
  click retrieval_cross_band_order "../../coding/sgmse/experiments/imkws_cross_band_opposed_edges_20261207/run01/experiment_report.md"
  retrieval_fullband_360 --> retrieval_level_shape["参考整体电平与谱形分量移位 · 仅移电平少中 83／78 · 仅移谱形少中 34／42 · 双复核完成 · 保留完整参考"]:::key
  click retrieval_level_shape "../low_snr_streaming_kws/threeword_cross_band_result_and_next_20261207.md#参考电平与谱形回放的结果与决定"
  retrieval_aux_shift --> retrieval_subband_aggregate["逐带整秒分轨监督 · 锁阈 DEV 优于逐帧 · 未过匹配供体门槛 · 固定配方结束"]:::key
  click retrieval_subband_aggregate "../low_snr_streaming_kws/threeword_subband_aggregate_supervision_preflight_20261207.md"
  retrieval_subband_aggregate --> retrieval_aggregate_donor_conditions["供体的词类与背景匹配 · DEV 多中 39、少误报 96、宏 F1 增 1.858 点 · 四项点门槛全过 · 双复核保留为机制对照"]:::key
  click retrieval_aggregate_donor_conditions "../low_snr_streaming_kws/threeword_subband_aggregate_supervision_preflight_20261207.md#匹配供体双复核与取舍"
  retrieval_fullband_360 --> retrieval_scratch_bn_ref["从零全频的批归一化状态校正 · TRAIN 同误报 400 对 402/816 · 分差残差降约 37% · 双复核结束固定配方"]:::key
  click retrieval_scratch_bn_ref "../low_snr_streaming_kws/threeword_scratch_bn_reference_design_20261207.md"
  retrieval_scratch_bn_ref --> retrieval_same_crop_rank["同背景裁窗配对排序 · 固定词提名 · 同误报共享与换配均为 950/2,040 · 结果复核中"]:::keyOpen
  click retrieval_same_crop_rank "../low_snr_streaming_kws/threeword_same_crop_ranking_preflight_20261207.md"
  retrieval_fullband_360 --> retrieval_neighbor_iqr["八近邻离散度选择背景参考 · TRAIN 960 条 · 相对功率与错时未过门槛 · 双复核后结束固定配方"]:::evidence
  click retrieval_neighbor_iqr "../../coding/sgmse/experiments/imkws_threeword_reference_dispersion_recovery_20261207/run01/experiment_report.md"
  retrieval_fullband_360 --> retrieval_same_exposure_ce["普通 ImKWS 同训练样本对照 · 全频宏 F1 60.76%，普通 56.99% · 误报净增 67 超上限 · 双复审完成"]:::evidence
  retrieval_same_exposure_ce --> retrieval_reference_shift
  retrieval_same_exposure_ce --> retrieval_scratch["主候选从零对照 · DEV 宏 F1 全频 65.99% · 中位数 65.06% · 普通从零 59.60% · 对中位数少中 39 且少误报 199 · 双复核完成 · 第 15、20 轮同轮补测已完成"]:::keyOpen
  click retrieval_scratch "../low_snr_streaming_kws/threeword_scratch_training_design_20261207.md"
  retrieval_scratch --> retrieval_scratch_same_epoch["公开补测 · 固定第 15、20 轮 · 全频少误报 256、245 次 · 命中差 +4、−7 · 未达命中门槛 · 双复审结束轮次补查"]:::key
  click retrieval_scratch_same_epoch "../../coding/sgmse/experiments/imkws_threeword_scratch_same_epoch_20261207/run01/public/metrics.json"
  retrieval_scratch --> retrieval_scratch_fourth["第四块独立复验 · 全频对中位数少中 6/120、少误报 19/960 · 三组联合判据均未过 · 双复核结束本次晋级"]:::key
  click retrieval_scratch_fourth "../low_snr_streaming_kws/threeword_scratch_training_design_20261207.md#第四块独立复验结果"
  retrieval_scratch_fourth --> retrieval_time_local_reference["机制对照 · 时间局部八帧 · 胜倒序 14/15，胜整秒中位数 1/15 · 双复核结束固定配方"]:::evidence
  click retrieval_time_local_reference "../low_snr_streaming_kws/threeword_time_local_reference_design_sol_max_20261207.md"
  retrieval_scratch_fourth --> off_up_coda["候选副方法 · 等量衰减移到词尾 · up 定位 0/12，off 配平 0/74 窗 · 原固定配方结束"]:::evidence
  click off_up_coda "../low_snr_streaming_kws/threeword_off_up_coda_design_sol_max_20261207.md"
  off_up_coda --> paired_off_up["候选副方法 · 同背景同人 off/up 排序 · 三臂各 120 步 · 双复核结束固定配方"]:::evidence
  click paired_off_up "../../coding/sgmse/experiments/imkws_threeword_paired_confuser_20261207/experiment_report.md"
  retrieval_fullband_360 --> retrieval_complementary_power["互补功率读出 · 固定配方收口 · 等误报下同位与错位预测逐条相同"]
  click retrieval_complementary_power "../low_snr_streaming_kws/complementary_power_result_sol_max_20261207.md"
  click retrieval_same_exposure_ce "../../coding/sgmse/experiments/imkws_clip_ordinary_exposure_20261207/run01/experiment_report.md"
  retrieval_ordinary_historical --> retrieval_ordinary_reference_swap["主候选机制消融 · 固定适应状态下全频参考 · 多中 51/2225 · 少误报 46/17775 · 宏 F1 +1.552 点 · 双复审完成"]:::evidence
  click retrieval_ordinary_reference_swap "../../coding/sgmse/experiments/imkws_fullband_ordinary_reference_swap_20261207/run01/experiment_report.md"
  retrieval_ordinary_reference_swap --> retrieval_reference_shift["主候选机制对照 · 公开 DEV 原参考较前后移位多命中 77／61 条 · 达到预签门槛 · 双复审完成"]:::evidence
  click retrieval_reference_shift "../low_snr_streaming_kws/threeword_reference_alignment_design_20261207.md"
  retrieval_reference_shift --> retrieval_reference_variation["参考频谱变化校准 · TRAIN 等误报对原分差净增 0 条 · 双复审结束固定配方"]
  click retrieval_reference_variation "../low_snr_streaming_kws/threeword_reference_variation_calibration_20261207.md"
  retrieval_ordinary_historical --> retrieval_complementary_training_views["副候选旧配方 · 八窗材料上界 0.921 / 0.485 点 · 双复审结束固定配方"]:::key
  click retrieval_complementary_training_views "../low_snr_streaming_kws/complementary_masking_materials_check_20261207.md"
  retrieval_complementary_training_views --> retrieval_natural_crop_timing["副候选接续 · 自然裁窗扩池 · 真时序与错时各净恢复 2/91 · 双复审结束固定配方"]:::key
  click retrieval_natural_crop_timing "../../coding/sgmse/experiments/imkws_clip_natural_crop_timing_20261207/run02/experiment_report.md"
  retrieval_ordinary_historical -.-> retrieval_repeat_background["训练曝光对照 · 双背景对两种重复单背景 · 命中 +11 / +13 条 · 宏 F1 +0.059 / −0.118 点 · 未达预设门槛 · 双复审结束作为副方法的探索"]:::key
  click retrieval_repeat_background "../../coding/sgmse/experiments/imkws_clip_repeat_background_20261207/run01/experiment_report.md"
  retrieval_correct_nomination_rejections --> retrieval_gain_position["副候选 · 背景增益位置 · TRAIN 同误报 40/600 · 同位命中 277 对原分差 278/360 · 双复审结束固定配方"]:::key
  click retrieval_gain_position "../low_snr_streaming_kws/threeword_gain_position_decision_20261207.md"
  retrieval_matched_continuation --> retrieval_independent_continuation["五组独立回放 · 领先 ImKWS 发布版 · 对原始全频未过点估计门槛 · 双复审结束固定续训晋级"]:::key
  click retrieval_independent_continuation "../../coding/sgmse/experiments/imkws_fullband_continuation_independent_20261207/experiment_report.md"
  retrieval_independent_continuation --> retrieval_historical_continuation["历史两面板回顾性补测 · 对发布版宏 F1 一胜一负"]:::evidence
  click retrieval_historical_continuation "../../coding/sgmse/experiments/imkws_fullband_continuation_historical_20261207/experiment_report.md"
  retrieval_historical_continuation --> retrieval_common_alarm_panels["三面板事后同误报 65/960 · 全频续训对中位数净命中 +3、0、+2/120 · 正式结果沿用 CAL 锁阈"]:::evidence
  click retrieval_common_alarm_panels "../../coding/sgmse/experiments/imkws_fullband_continuation_historical_20261207/experiment_report.md#事后等误报检查"
  click retrieval_matched_continuation "../low_snr_streaming_kws/threeword_aligned_teacher_20261207.md#双复审与决定"
  click retrieval_random_reference "../../coding/sgmse/experiments/imkws_matched_random_reference_20261206/experiment_report.md"
  retrieval_public_dev --> retrieval_zero_db["0 dB 同素材回放 · 两项晋级判据未过 · 等 770 次误判净增 28 条 · 双复审归档"]:::key
  retrieval_public_dev --> retrieval_clip_reject["三词片段拒识训练 · 双复审结束固定配方"]:::evidence
  click retrieval_clip_reject "../../coding/sgmse/experiments/imkws_clip_rejection_rank_20261206/experiment_report.md"
  click retrieval_source_lock "../../coding/sgmse/experiments/imkws_minus10_background_retrieval_20261203/experiment_report.md#逐一留出背景来源的阈值复算"
  matched --> retrieval_f1["四类宏 F1 补算 · 候选 58.01% · 全频 57.83% · 普通续训 56.85%"]
  click retrieval_f1 "../low_snr_streaming_kws/candidate_advancement_execution_audit_astra_max_20261205.md#四类-f1-的存档复算"
  retrieval_full --> retrieval_stream["四组因果前向验收 · 开发流名册已核"]
  retrieval_stream --> retrieval_stream_impl["23:01 · 三词零训练连续流回放启动"]
  retrieval_stream_impl --> retrieval_stream_result["23:21 · 四组锁点均 0/60 · 未过晋级线"]
  retrieval_stream_result --> retrieval_stream_closed["23:32 · 精确断点双复审 · 结束固定连续流配方"]
  retrieval_stream_closed -.-> retrieval_false_alerts["少误触能否迁移到流式识别 · 有条件复议 · 先取得因果开发流的跨来源按时净增"]
  retrieval_false_alerts --> retrieval_aligned["12-05 11:49 · 同一音频单窗和滚动回放启动"]
  retrieval_aligned --> retrieval_aligned_result["12:00 双复审 · 结束本次固定流式配方 · 保留等误触单窗排序线索"]
  retrieval_aligned_result --> retrieval_gain_check["复议 · 同一波形固定 +26 dB · 单窗恢复 · 固定滚动配方结束"]
  click retrieval_gain_check "../../coding/sgmse/experiments/imkws_minus10_fixed_gain_20261205/experiment_report.md"
  retrieval_gain_check --> retrieval_rolling_rank["全流分数复算 · 全频 201/541 有按时真词首选 · 胜过本流错时或错词峰值 43/541 · 中位数 53/541"]
  click retrieval_rolling_rank "../../coding/sgmse/experiments/imkws_minus10_fixed_gain_20261205/experiment_report.md#标称词尾后的候选分数排序"
  retrieval_rolling_rank --> retrieval_tail_coverage["词尾参考补算 · 151/541 有可估区间 · 可能按时的同词峰值全频 15/95、中位数 18/96"]
  click retrieval_tail_coverage "../../coding/sgmse/experiments/imkws_minus10_fixed_gain_20261205/experiment_report.md#补全自动词尾后的复算"
  class retrieval_rolling_rank,retrieval_tail_coverage evidence
  retrieval_reopen_evidence --> retrieval_same_pcm["极端压力副实验 · 同波形连续流可能按时上界均为 1/95 · 固定全局阈值结束"]:::key
  click retrieval_same_pcm "../../coding/sgmse/experiments/imkws_minus10_microset_stop_stream_20261206/experiment_report.md#双复审决定"
  retrieval_same_pcm --> retrieval_rank_refinement["全频配对短训 · 四组 CAL 各 0/121 · 双复审结束固定配方"]:::key
  click retrieval_rank_refinement "../../coding/sgmse/experiments/imkws_minus10_retrieval_rank_refinement_20261206/experiment_report.md"
  retrieval_gain_check --> retrieval_vad_schedule["独立语音结束选择分类时刻 · 双复审收口"]
  retrieval_vad_schedule --> retrieval_enhanced_vad["仅在语音结束支路降噪 · 22 对 23 命中，各 17 次未匹配 · 双复审结束固定配方"]
  click retrieval_vad_schedule "../../coding/sgmse/experiments/imkws_minus10_vad_schedule_20261205/experiment_report.md"
  retrieval_enhanced_vad --> retrieval_acoustic_tail["共同声学词尾敏感性 · 自动区间下全频增强至少 7 次未匹配，放宽 15 毫秒后至少 4 次"]
  click retrieval_acoustic_tail "../../coding/sgmse/experiments/imkws_minus10_enhanced_vad_20261205/experiment_report.md#音素-ctc-和干音频谱的共同词尾区间"
  click retrieval_enhanced_vad "../../coding/sgmse/experiments/imkws_minus10_enhanced_vad_20261205/experiment_report.md"
  click retrieval_aligned "../../coding/sgmse/experiments/imkws_minus10_aligned_rolling_20261205/experiment_report.md#工程验收与排队"
  click retrieval_aligned_result "../../coding/sgmse/experiments/imkws_minus10_aligned_rolling_20261205/experiment_report.md#双复审决定"
  click retrieval_false_alerts "../../coding/sgmse/experiments/imkws_minus10_background_retrieval_20261203/experiment_report.md#全频检索与时间中位数的存档复算"
  retrieval_false_alerts -.-> retrieval_independent_train["MSWC TRAIN 索引已扫完 · stop 1,431，yes 2,331，up 0"]
  click retrieval_independent_train "../low_snr_streaming_kws/mswc_three_word_train_index_20261206.md"
  retrieval_independent_train -.-> retrieval_independent_audio["独立正例材料已验收 · stop · Microset 英语 TRAIN 匹配 1,918 条 stop · 按已知曝光排重及工程预留后余 1,336 个独立配对 · 12 条解码验收通过"]
  click retrieval_independent_audio "../low_snr_streaming_kws/mswc_three_word_audio_access_20261206.md"
  retrieval_independent_audio --> retrieval_stop_design["−10 dB 独立切片复验 · 两折各 256 条 stop / 2,048 条非目标词 · 四组同适应 · 独立折：26 对 20/256，误触 10 对 12/2,048 · 未达晋级线，双复审结束固定配方"]
  click retrieval_stop_design "../../coding/sgmse/experiments/imkws_minus10_microset_stop_slice_20261206/recovery01/attempt-1/experiment_report.md"
  retrieval_stop_design -.-> retrieval_reopen_evidence["有条件复议 · 独立切片多中 6/256 · 匹配连续流尚缺跨来源按时增益"]
  click retrieval_reopen_evidence "../../coding/sgmse/experiments/imkws_minus10_background_retrieval_20261203/experiment_report.md#连续流复议核对"
  retrieval_stop_design --> retrieval_budget_sensitivity["七档校准额度复算 · 较中位数各多中 1–6/256 · 对 ImKWS 的差值随档位变化"]
  click retrieval_budget_sensitivity "../../coding/sgmse/experiments/imkws_minus10_background_retrieval_20261203/experiment_report.md#独立切片的校准误触额度敏感性"
  class retrieval_budget_sensitivity evidence
  retrieval --> rival["局部竞争词 · 收口"]
  rival --> coarse["粗时频增益 · 收口"]
  coarse --> half["前半秒历史门控 · 收口"]
  half --> lock["同词触发锁 · 收口"]
  coarse --> band["12-04 · 频带内时间分支 · 收口"]
  band --> once["一次发报监督 · 收口"]
  once --> clean["同次干净前缀监督 · 收口"]
  classDef key fill:#ffedd5,stroke:#c2410c,color:#431407,stroke-width:2px
  classDef keyOpen fill:#ede9fe,stroke:#6d28d9,color:#2e1065,stroke-width:4px
  classDef evidence fill:#ccfbf1,stroke:#0f766e,color:#134e4a,stroke-width:2px
  class retrieval_decision,retrieval_stop_design key
  class retrieval,retrieval_gain,retrieval_source_lock,retrieval_f1,retrieval_independent_train,retrieval_independent_audio evidence
  class retrieval_full,retrieval_false_alerts,retrieval_reopen_evidence keyOpen
```

前六项采用同一批 541 条口令和 4,328 条非口令的一秒开发片段，后续采用 541 个目标的连续流。一秒片段从 Speech Commands v2 官方验证划分取音频，再按本地清单叠加 ESC-50 噪声。ImKWS 原论文使用官方 TEST，并报告四类 F1。官方 TEST 仍封存。 [片段口径](../low_snr_streaming_kws/README.md#首轮短训与当前实现) · [连续流口径](../low_snr_streaming_kws/README.md#同协议外部对照的工程验收)

| 候选 | 提出依据和最近结果 |
| --- | --- |
| 逐条条件统计插值 | 用每条混音的归一化前统计距离决定源统计的插值。候选与固定插值均为 21.74% 宏召回，误触 22、25 次。 [首轮提案与实验](../../coding/sgmse/experiments/imkws_minus10_conditional_first_fit_20261203/experiment_report.md) · [Astra 复审](../low_snr_streaming_kws/first-fit-run01/route_astra.md) |
| 词内有序配对 | 统计插值后仍有大量真词低分，遂检验词内时序配对。正序和无序为 22.76%、23.25%，误触 19、20 次。 [提案复核](../low_snr_streaming_kws/order_design_sol.md) · [实验](../../coding/sgmse/experiments/imkws_minus10_ordered_pair_20261203/experiment_report.md) · [Astra 复审](../low_snr_streaming_kws/order-fit-run01/route_astra.md) |
| 跨系数误差相关性 | 把恢复特征的不确定性传给第一层滤波器。候选和普通监督为 22.43%、23.08%，误触 45、20 次。 [设计](../low_snr_streaming_kws/covariance_design_lead.md) · [实验](../../coding/sgmse/experiments/imkws_minus10_covariance_20261203/experiment_report.md) · [Astra 复审](../low_snr_streaming_kws/covariance-fit-run01/route_astra.md) |
| 窗内背景帧检索 | 用窗内其他时刻估计背景，排除待估频带以减少泄漏。首轮候选和等宽异带对照的宏召回为 24.18%、24.58%，误触 17、21 次。作者发布版在相同评估片段上为 22.92%、37 次，当时训练曝光有差异。补测共用混音、批序、120 步续训和作者适应后，候选和普通续训分别命中 139、126/541，误触 20、21 次。四段目标噪声里，候选和等宽异带各命中 5/227。事后统一到 20 次误触时，候选和全频组各命中 139/541。 [设计](../low_snr_streaming_kws/retrieval_design_lead.md) · [首轮与补测](../../coding/sgmse/experiments/imkws_minus10_background_retrieval_20261203/experiment_report.md) · [Astra 复审](../low_snr_streaming_kws/retrieval-fit-run01/common_adaptation_route_astra_max.md) |
| 全频背景帧检索 | 从原直接对照中提名。已选型的 −10 dB 三词切片逐一留出背景原件锁阈后，全频与同容量时间中位数分别命中 139、122/541，误触 23、26/4,328 次。净增 17 条中 15 条来自 `stop`。双方独有的 21 条命中上，两组均把真词排第一，过阈情况不同。去掉狗声原件后仍净增 17 条，误触为 15 对 14。背景隔离仅用于阈值重算。−5 dB 连续流四组各自锁阈后均命中 0/60，均零未匹配，未达到相对两个内部对照各净增 3/60 的门槛。该轮说话人与旧三词面板互斥，原噪声已见。 [逐背景与逐条复算](../../coding/sgmse/experiments/imkws_minus10_background_retrieval_20261203/experiment_report.md#逐一留出背景来源的阈值复算) · [连续流结果](../../coding/sgmse/experiments/imkws_fullband_stream_dev_20261204/experiment_report.md) |
| 局部竞争词 | 从重复的近音误触提名局部竞争类。候选和普通 33 词分类为 24.02%、24.21%，误触 25、22 次。 [提案](../low_snr_streaming_kws/retrieval-fit-run01/route_astra.md) · [实验](../../coding/sgmse/experiments/imkws_minus10_local_competitor_20261203/experiment_report.md) · [Astra 复审](../low_snr_streaming_kws/competitor-fit-run01/route_astra.md) |
| 粗时频增益 | 从分轨掩码与语音增强的时频处理借鉴，在增益前端显式建模时间和频带交互。纯混音短训在同为 22 次误触时，比最强匹配组高 0.76 个宏召回百分点，门槛为 2 个百分点。 [设计复核](../low_snr_streaming_kws/coarse_gain_design_review_sol.md) · [实验](../../coding/sgmse/experiments/imkws_minus10_coarse_gain_20261203/experiment_report.md) · [Astra 复审](../low_snr_streaming_kws/coarse-gain-fit-run01/route_astra_max.md) |
| 前半秒历史门控 | 将窗外半秒音频引入，匹配普通融合和末端偏置等控制。五组在锁定连续流工作点均命中 0/541。 [提案](../low_snr_streaming_kws/coarse-gain-fit-run01/route_astra_max.md) · [实验](../../coding/sgmse/experiments/imkws_minus10_half_second_history_20261203/experiment_report.md) · [Astra 复审](../low_snr_streaming_kws/history-fit-run01/route_astra_max.md) |
| 同词触发锁 | 复查声学词尾并抑制重复发报。作者组由 29/541 命中、72 次误触变为 10/541、51 次，复算还失去相邻同词的第二次命中。 [提案](../low_snr_streaming_kws/history-fit-run01/route_astra_max.md) · [回放](../../coding/sgmse/experiments/imkws_endpoint_replay_20261203/experiment_report.md) · [Astra 复审](../low_snr_streaming_kws/history-fit-run01/endpoint_replay_route_astra_max.md) |
| 频带内时间分支 | 借鉴语音增强，在各 Mel 频带内用因果时间卷积直接辅助识别。物理频带与等幅全带混合分支均命中 0/541。粗时频增益已先试过在前端使用轴向结构。 [提案](../low_snr_streaming_kws/history-fit-run01/next_fit_astra.md) · [实验](../../coding/sgmse/experiments/imkws_band_time_streaming_20261204/experiment_report.md) · [Astra 复审](../low_snr_streaming_kws/history-fit-run01/band_time_route_astra_max.md) |
| 一次发报监督 | 训练期要求真实口令在合法窗内发报一次，抑制窗外及重复发报。候选和逐帧对照命中 6、12/541，误报 8、10 次。 [提案](../low_snr_streaming_kws/history-fit-run01/band_time_route_astra_max.md) · [实验](../../coding/sgmse/experiments/imkws_single_emission_streaming_20261204/experiment_report.md) · [Astra 复审](../low_snr_streaming_kws/history-fit-run01/single_emission_route_astra_max.md) |
| 同次干净前缀监督 | 对齐同一次发音的干净和含噪前缀。候选、跨人同词和普通组分别命中 14、10、12/541，误报 16、7、12 次，候选超过误报上限 4 次。 [提案](../low_snr_streaming_kws/history-fit-run01/single_emission_route_astra_max.md) · [实验](../../coding/sgmse/experiments/imkws_clean_prefix_streaming_20261204/experiment_report.md) · [Astra 复审](../low_snr_streaming_kws/history-fit-run01/clean_prefix_route_astra_xhigh.md) |

### 十词 −5 dB 从按时发报到真词排序

```mermaid
flowchart TD
  out["12-04 · 低误报工作点与声学词尾诊断"] --> margin["困难竞争类分差 · 收口"]
  margin --> timing["词尾前后拒识 · 收口"]
  timing --> hist["短分数历史发报头 · 收口"]
  hist --> ce["扩源 CE 与 MACR 短程对照"]
  ce --> pair["词尾前后分差配对 · 收口"]
  pair --> ranking["跨录音告警排序 · 收口"]
  ranking --> uav_match["普通逐点组与 2026 旋翼噪声作者模型 · 同输入八词 6 对 0/160"]
  uav_match -.-> uav_followup["关键复验 · 八词外部比较保留复议 · 需同发报时钟、严格工作点和充分目标覆盖"]
  ranking --> cells["真实位置的时频格监督 · 收口"]
  ce --> macr["2026 MACR 本地同训练条件重建"]
  macr --> timing_check["严格词尾补测 · 真词很少排第一"]
  timing_check --> ctc["正序音素 CTC · 与普通分类和倒序对照"]
  ctc --> ctc_score["三组已锁阈 · 校准零命中"]
  ctc_score --> ctc_recovery["原评分超时 · 三核接续拟合评分"]
  ctc_recovery --> ctc_result["三组均 0/200 · 正序未晋级"]
  ctc_result --> ctc_review["Astra max 与 Sol max 复审 · 固定配方结束"]
  ctc_review --> vad["Astra 提案 · 冻结 VAD 确认语音结束"]
  vad --> vad_design["12-04 · 启动校准回放"]
  vad_design --> vad_fit["锁点均为 0/200 · 拟合未晋级"]
  vad_fit --> vad_paced["实节拍 40 条验收"]
  vad_paced --> vad_review["Astra 与 Sol 复审 · 固定规则结束"]
  ctc_review -.-> acoustic["Sol 提案 · 120 毫秒声学历史发报头"]
  acoustic --> acoustic_prep["12-04 · 等容量对照进入实现"]
  acoustic_prep --> acoustic_fixture["合成验收完成"]
  acoustic_fixture --> acoustic_sign["21:07 · 有界短训签发"]
  vad_review --> acoustic_sign
  acoustic_sign --> acoustic_run["21:08 · 两头各 1,200 步已启动"]
  acoustic_run --> acoustic_fit["三路锁点 0/200 · 拟合未晋级"]
  acoustic_fit --> acoustic_paced["实节拍验收 · 三路均 0/20"]
  acoustic_paced --> acoustic_review["双复审 · 结束固定声学历史头"]
  acoustic_review --> ds_prefix["Astra 提案 · 完整词与缺末音前缀竞争"]
  ds_prefix --> ds_prefix_design["Sol 独立复核 · 三组共用末音窗口"]
  ds_prefix_design --> ds_prefix_eng["合成验收 · DS-KWS 公开第一阶段检查点"]
  ds_prefix_eng --> ds_prefix_run["21:55 · 零训练对照已启动"]
  ds_prefix_run --> ds_prefix_fit["加速回放 · 三组锁点均 0/200 · 低于事前晋级线"]
  ds_prefix_fit --> ds_prefix_paced["实节拍验收 · 三组均 0/20"]
  ds_prefix_paced --> ds_prefix_review["双复审 · 结束缺末音竞争配方"]
  ds_prefix_review --> ds_timing_replay["Astra 提案 · 存档对比 DS 直接发报与声学词尾核验"]
  ds_timing_replay --> ds_timing_result["三路锁点均 0/200 · Sol 复核后结束词尾筛查"]
  ds_timing_result --> noise_full["十词分轨降背景 10 dB · 双复审结束固定配方"]
  noise_full --> noise_zero["参考背景完全去除 · 两模型锁点均 1 对 1 / 200"]
  noise_zero --> noise_zero_review["排序组拟合事后净增 7 / 200 · 校准早报 11 次 · 固定配方结束"]
  noise_full --> word_calibration["训练侧词别分数校准 · 三路锁点 1、0、1 / 200 · 双复审结束"]
  word_calibration --> ds_m2["DS-KWS-M2 · 正确词与等长错词查询 · 00:05 开始回放"]
  ds_m2 --> ds_m2_result["00:20 · 三路锁点均 0/200 · 离线未过线"]
  ds_m2_result --> ds_m2_review["00:27 · 双复审结束固定 M2 核验"]
  ds_m2_review --> ds_ce_agreement["Astra 提案 · DS 与普通分类器同词一致筛选"]
  ds_ce_agreement --> ds_ce_result["00:44 · 同词与任意口令均命中同一条 · 未过晋级线"]
  ds_ce_result --> ds_ce_review["00:57 · 双复审结束固定同词门控"]
  ds_ce_review --> ce_frame_margin["Astra 提案 · 冻结分类器池化前的逐帧词别分差"]
  ce_frame_margin --> ce_frame_margin_fixture["Sol 独立设计与三路特征合成验收完成 · 接入训练及评分"]
  ce_frame_margin_fixture --> ce_frame_margin_run["01:19 · 正式短训启动 · 1,918 条 TRAIN 流"]
  ce_frame_margin_run --> ce_frame_margin_result["01:19 · 五组锁点均 0/200 · 有序组未过晋级线"]
  ce_frame_margin_result --> ce_frame_margin_review["01:38 · 双复审结束固定有序读出"]
  ce_frame_margin_review --> ds_ce_second["Astra 提案 · 普通分类器拒识时核验第二名同词的提名"]
  ds_ce_second --> ds_ce_second_design["Sol 复算 · 泛拒识锁点仍为 1/200"]
  ds_ce_second_design --> ds_ce_second_signoff["正式签发 · 99 项合成对照通过 · 单核零训练"]
  click ds_ce_second_signoff "../../coding/sgmse/experiments/kws_ten_word_ds_ce_second_20261205/execution_signoff.md"
  ds_ce_second_signoff --> ds_ce_second_run["01:49 · 单核回放启动 · 先落盘校准锁点"]
  ds_ce_second_run --> ds_ce_second_result["01:53 · 五组锁点均 1/200 · 候选净增 0"]
  click ds_ce_second_result "../../coding/sgmse/experiments/kws_ten_word_ds_ce_second_20261205/experiment_report.md#正式读数"
  ds_ce_second_result --> ds_ce_second_review["双复审 · 共同校准额度下无净增 · 固定配方结束"]
  click ds_ce_second_review "../../coding/sgmse/experiments/kws_ten_word_ds_ce_second_20261205/experiment_report.md#双复审决定"
  ds_ce_second_review --> word_end_displacement["Astra 提议改变词内时长以移动原词尾 · 独立设计复核"]
  click word_end_displacement "../low_snr_streaming_kws/ds_ce_second_result_route_astra_max_20261205.md#仍可检验的机制"
  word_end_displacement --> word_end_displacement_design["Sol max 独立设计 · 两套词尾代理均支持 109 条两帧发音"]
  click word_end_displacement_design "../low_snr_streaming_kws/word_end_displacement_design_sol_20261205.md"
  word_end_displacement_design -.-> word_end_displacement_pcm["TRAIN 波形验收与各词覆盖"]
  click word_end_displacement_pcm "../../codex-state/tools/kws-ten-word-20261204/word-end-displacement-prep/README.md"
  word_end_displacement_design --> word_end_displacement_fit["三组单核短训 · 两词四人提供辅助拍 · 锁点各 0/200"]
  click word_end_displacement_fit "../../coding/sgmse/experiments/kws_ten_word_end_displacement_20261205/experiment_report.md#自然流评分"
  word_end_displacement_fit --> word_end_displacement_review["双复审 · 普通逐拍事后多于 MACR 一条 · 校准超限 · 固定配方结束"]
  click word_end_displacement_review "../../coding/sgmse/experiments/kws_ten_word_end_displacement_20261205/experiment_report.md#双复审决定"
  word_end_displacement_review --> natural_completion["全参数自然词尾监督 · 暂缓 · 需补足具有确定时序反差的配对"]
  click natural_completion "../low_snr_streaming_kws/word_end_displacement_route_astra_max_20261205.md#建议签发一项自然发音的匹配训练"
  natural_completion --> natural_completion_material["TRAIN 资格 · 196 条互斥正拍 · 确定时序反差 0 组"]
  click natural_completion_material "../../codex-state/tools/kws-ten-word-20261204/natural-completion-prep/README.md"
  natural_completion_material --> natural_energy_anchor["固定能量时标 · 31 对合法窄窗 · 参考词尾仍重叠至少 70 毫秒 · 暂缓训练"]
  click natural_energy_anchor "../../codex-state/tools/kws-ten-word-20261204/natural-completion-prep/README.md#固定能量时标的归档配对"
  natural_energy_anchor --> early_identity_gate["Astra max 排期 · 优先早窗辨词和发报门对照 · 独立复核及材料准备"]
  click early_identity_gate "../low_snr_streaming_kws/natural_completion_route_astra_max_20261205.md"
  early_identity_gate --> early_identity_signed["02:59 · 三臂全参数短训启动 · 各 1,400 步"]
  click early_identity_signed "../../coding/sgmse/experiments/kws_ten_word_early_identity_20261205/execution_signoff.md"
  early_identity_signed --> early_identity_result["三臂锁点各 0/200 · 早窗真词居首比同结构对照净增 23/200 · 发报门结束"]
  click early_identity_result "../../coding/sgmse/experiments/kws_ten_word_early_identity_20261205/experiment_report.md#双复审决定"
  early_identity_result --> early_identity_direct["冻结身份直接发报 · 早窗 1/200、完成窗 0/200、历史逐点 1/200 · 未过线"]
  click early_identity_direct "../../coding/sgmse/experiments/kws_ten_word_direct_identity_20261205/experiment_report.md"
  early_identity_direct --> identity_state["Astra 提议及 Sol 复核 · 共用完成时钟比较跨帧词身份"]
  click identity_state "../low_snr_streaming_kws/identity_state_route_astra_max_20261205.md"
  identity_state --> identity_state_run["03:30 · 工程验收通过 · 同检查点两读出正式短训启动"]
  click identity_state_run "../../coding/sgmse/experiments/kws_ten_word_identity_state_20261205/experiment_report.md#运行签发"
  identity_state_run --> identity_state_result["两读出均 0/200 · 固定时钟换真词仍为零 · 双复审结案"]
  click identity_state_result "../../coding/sgmse/experiments/kws_ten_word_identity_state_20261205/experiment_report.md#双复审决定"
  identity_state_result --> identity_duration["从估计发音起点计时 · 对照固定等待及等量抑制 · 已签发零训练回放"]
  click identity_duration "../../coding/sgmse/experiments/kws_ten_word_identity_duration_20261205/experiment_report.md#运行签发"
  identity_duration --> identity_duration_result["四路锁点均 0/200 · 同条发音仍早报 · 双复审结束固定配方"]
  click identity_duration_result "../../coding/sgmse/experiments/kws_ten_word_identity_duration_20261205/experiment_report.md#双复审决定"
  identity_duration_result --> contiguous_cells["等能量的相邻与分散线索 · 独立设计复核通过"]
  click contiguous_cells "../low_snr_streaming_kws/identity_duration_result_route_astra_max_20261205.md#建议签发一轮等能量连续线索诊断"
  contiguous_cells --> contiguous_cells_signed["两 CPU 线程、零训练 · 已签资格和模型回放"]
  click contiguous_cells_signed "../../coding/sgmse/experiments/kws_ten_word_contiguous_cells_20261205/execution_signoff.md"
  contiguous_cells_signed --> contiguous_cells_result["真词首位 76、76、77/109 · 均 0/332 按时发报 · 固定布局结束"]
  click contiguous_cells_result "../../coding/sgmse/experiments/kws_ten_word_contiguous_cells_20261205/experiment_report.md#双复审决定"
  contiguous_cells_result --> counterfactual_completion["同提名、同等待 · 比较实际后续与模拟背景后续 · 设计复核"]
  click counterfactual_completion "../low_snr_streaming_kws/contiguous_cells_result_route_astra_max_20261205.md"
  counterfactual_completion --> counterfactual_signed["三臂固定 40 毫秒等待 · 两 CPU 线程 · 已签正式比较"]
  click counterfactual_signed "../../coding/sgmse/experiments/kws_ten_word_counterfactual_completion_20261205/execution_signoff.md"
  counterfactual_signed --> counterfactual_train_gate["8,304 条 TRAIN 混音 · 43 正例、20 负例、1 早报 · 止于材料资格"]
  click counterfactual_train_gate "../../coding/sgmse/experiments/kws_ten_word_counterfactual_completion_20261205/experiment_report.md#train-资格终态"
  counterfactual_train_gate --> controlled_completion["同一完整发音三时点监督 · 冻结自然提名 · 已签三组拟合"]
  click controlled_completion "../../coding/sgmse/experiments/kws_ten_word_controlled_completion_20261205/execution_signoff.md"
  controlled_completion --> controlled_completion_result["锁点 1、2、0/200 各零未匹配 · 普通组外部差值已复算 · 双复审收口"]
  click controlled_completion_result "../../coding/sgmse/experiments/kws_ten_word_controlled_completion_20261205/experiment_report.md#双复审决定"
  controlled_completion_result --> causal_template["多人同词模板对齐估计词尾 · 低阈提名覆盖 34/200 标称与 11/200 确定 · 设计复核"]
  click causal_template "../low_snr_streaming_kws/controlled_completion_route_astra_max_20261205.md#建议签发一次模板对齐比较"
  causal_template --> causal_template_preparation["Sol max 复算覆盖及模板资格 · 共路径三组 · 工程准备"]
  click causal_template_preparation "../low_snr_streaming_kws/causal_template_design_sol_20261205.md"
  causal_template_preparation --> causal_template_fixture["对齐核心通过 160 项合成路径核查 · 集成验收通过"]
  click causal_template_fixture "../../coding/sgmse/experiments/kws_ten_word_causal_template_20261205/experiment_report.md#工程验收"
  causal_template_fixture --> causal_template_signed["05:31 · 已签三组开发回放 · 两 CPU 线程、零训练"]
  click causal_template_signed "../../coding/sgmse/experiments/kws_ten_word_causal_template_20261205/execution_signoff.md"
  causal_template_signed --> causal_template_result["三组命中 2、0、0/200 · 未匹配 2、0、1 次"]
  click causal_template_result "../../coding/sgmse/experiments/kws_ten_word_causal_template_20261205/experiment_report.md#正式结果"
  causal_template_result --> causal_template_sol["Sol max 独立复算 · 合并历史锁点仅 3/200"]
  click causal_template_sol "../low_snr_streaming_kws/causal_template_result_sol_20261205.md#门控余量与投入判断"
  causal_template_sol --> causal_template_closed["Astra 与 Sol 双复审 · 结束模板与整词距离的固定配方"]
  click causal_template_closed "../../coding/sgmse/experiments/kws_ten_word_causal_template_20261205/experiment_report.md#双复审决定"
  causal_template_closed --> direct_phone_ctc["33 词音素直接竞争 · 设计复核与工程准备"]
  click direct_phone_ctc "../low_snr_streaming_kws/causal_template_route_astra_max_20261205.md#建议用本地音素模型直接提名"
  direct_phone_ctc --> direct_phone_ctc_training["正倒序各完成 1,400 步 · 两套音素头验收"]
  click direct_phone_ctc_training "../../coding/sgmse/experiments/kws_ten_word_direct_phone_ctc_20261205/experiment_report.md#训练结果"
  direct_phone_ctc_training --> direct_phone_ctc_replay["五路回放终态 · 正倒序全空白 · 开发 0、0、0、0、1 / 200"]
  click direct_phone_ctc_replay "../../coding/sgmse/experiments/kws_ten_word_direct_phone_ctc_20261205/experiment_report.md#正式评分结果"
  direct_phone_ctc_replay --> direct_phone_ctc_closed["Astra 与 Sol 双复审 · 结束尾随空白固定配方"]
  click direct_phone_ctc_closed "../../coding/sgmse/experiments/kws_ten_word_direct_phone_ctc_20261205/experiment_report.md#双复审决定"
  direct_phone_ctc_closed --> phone_progress_design["同次干音的音素进度监督 · 设计复核与工程准备"]
  click phone_progress_design "../low_snr_streaming_kws/direct_phone_ctc_route_astra_max_20261205.md#一笔可以改变投入的短训"
  phone_progress_design --> phone_progress_teacher["初步训练资格 · 332 条中可配 112 对，覆盖十词"]
  click phone_progress_teacher "../../coding/sgmse/experiments/kws_ten_word_phone_progress_20261205/experiment_report.md#train-教师资格"
  phone_progress_teacher --> phone_progress_fit_prep["核实际 10 毫秒标签 · 并行准备三臂短训"]
  click phone_progress_fit_prep "../../coding/sgmse/experiments/kws_ten_word_phone_progress_20261205/experiment_report.md#三臂短训准备"
  phone_progress_fit_prep --> phone_progress_signed["109 对通过实际到达格筛选 · 签发三臂训练与同输入外部对照"]
  click phone_progress_signed "../../coding/sgmse/experiments/kws_ten_word_phone_progress_20261205/execution_signoff.md"
  phone_progress_signed --> phone_progress_result["三臂锁点各 0/200 · 事后两次额度命中同一批 12 条"]
  click phone_progress_result "../../coding/sgmse/experiments/kws_ten_word_phone_progress_20261205/experiment_report.md#正式评分"
  phone_progress_result --> phone_progress_closed["双复审结束固定配方 · 外部领先与同时间格补算已处置"]
  click phone_progress_closed "../../coding/sgmse/experiments/kws_ten_word_phone_progress_20261205/experiment_report.md#双复审决定"
  phone_progress_closed --> phone_endpoint_probe["冻结正倒序权重比较三种词尾读出 · TRAIN 诊断准备"]
  click phone_endpoint_probe "../low_snr_streaming_kws/direct_phone_ctc_terminal_sol_max_20261205.md#口令任务内下一项判别"
  phone_endpoint_probe --> phone_endpoint_result["末音读出 0/40 · 整窗 2/40、普通词误判 4/40 · 未触发开发复验"]
  click phone_endpoint_result "../../coding/sgmse/experiments/kws_ten_word_phone_endpoint_train_probe_20261205/experiment_report.md#正式结果"
  phone_endpoint_result --> ds_completion_path_mass["DS-KWS 完整词路径的末音时间约束 · 冻结 TRAIN 对照"]
  click ds_completion_path_mass "../../coding/sgmse/experiments/kws_ten_word_ds_completion_path_mass_20261205/experiment_report.md#冻结签发"
  ds_completion_path_mass --> ds_completion_path_mass_result["207 条留出目标 · 锁点 0、0、1、1 · 双复审结束固定配方"]
  click ds_completion_path_mass_result "../../coding/sgmse/experiments/kws_ten_word_ds_completion_path_mass_20261205/experiment_report.md#正式结果"
  ds_completion_path_mass_result --> ds_start_hypothesis["两种搜索确定窗提名并集 126 条 · 08:21 启动起点选择匹配对照"]
  click ds_start_hypothesis "../../coding/sgmse/experiments/kws_ten_word_ds_start_marginal_20261205/experiment_report.md"
  ds_start_hypothesis --> ds_start_result["08:28 验收 · 求和和取最大均 0/207 · 未达晋级线"]
  click ds_start_result "../../coding/sgmse/experiments/kws_ten_word_ds_start_marginal_20261205/experiment_report.md#正式结果"
  ds_start_result --> ds_noise_attenuation["08:42 启动 DS-KWS 同流背景衰减 · 587 条 TRAIN 流 · 零训练"]
  click ds_noise_attenuation "../../coding/sgmse/experiments/kws_ten_word_ds_noise_attenuation_20261205/experiment_report.md"
  ds_noise_attenuation --> ds_noise_attenuation_result["背景减弱 10 dB · 确定窗真词提名 102→150/207 · 锁点命中 1→0 · 结束固定配方"]
  click ds_noise_attenuation_result "../../coding/sgmse/experiments/kws_ten_word_ds_noise_attenuation_20261205/experiment_report.md#双复审决定"
  ds_noise_attenuation_result --> ds_reference_window["关键诊断 · 给定本次发音参考词尾窗并重锁阈值 · 原混音与背景衰减命中 30、67/207 · 严格未匹配 3、1 次"]
  click ds_reference_window "../low_snr_streaming_kws/cross_candidate_scientific_audit_astra_max_20261205.md"
  ds_noise_attenuation_result --> cross_bg_design["跨背景配对训练 · 同次配对、匹配打乱、普通困难负例 · 工程准备"]
  click cross_bg_design "../low_snr_streaming_kws/cross_background_design_sol_max_20261205.md"
  cross_bg_design --> cross_bg_started["09:32 正式启动 · 三组各 1,400 步 · 同流 DS-KWS 和 MACR"]
  click cross_bg_started "../../coding/sgmse/experiments/kws_ten_word_cross_background_20261205/experiment_report.md#冻结签发"
  cross_bg_started --> cross_bg_local["09:35 本地三组锁点均 0/200 · 提名同一批 38 条 · 外部在跑"]
  click cross_bg_local "../../coding/sgmse/experiments/kws_ten_word_cross_background_20261205/experiment_report.md#本地三臂结果"
  cross_bg_local --> cross_bg_local_review["Astra 与 Sol 复核 · 配对配方未过线 · 等同流外部评分找可追踪错例"]
  click cross_bg_local_review "../../coding/sgmse/experiments/kws_ten_word_cross_background_20261205/experiment_report.md#本地结果的独立复核"
  cross_bg_local_review --> cross_bg_tail_bound["原区间内任选有利词尾 · 两折守告警预算 · 三臂上界均 0/200"]
  click cross_bg_tail_bound "../../coding/sgmse/experiments/kws_ten_word_cross_background_20261205/experiment_report.md#词尾区间敏感性"
  cross_bg_tail_bound --> cross_bg_external_result["10:11 同流外评验收 · 五组锁点均 0/200 · DS-KWS 确定窗真词居首 57 条"]
  click cross_bg_external_result "../../coding/sgmse/experiments/kws_ten_word_cross_background_20261205/experiment_report.md#同流外部对照验收"
  cross_bg_external_result --> cross_bg_external_tails["外评词尾复算 · 校准 ≤1 次未匹配 · 确定窗各 0/200 · 最有利词尾各至多 1/200"]
  click cross_bg_external_tails "../../coding/sgmse/experiments/kws_ten_word_cross_background_20261205/experiment_report.md#外部告警的词尾敏感性"
  cross_bg_external_tails --> cross_bg_word_threshold_bound["任意逐词阈值 · 确定命中上界 DS-KWS 3/200、MACR 4/200"]
  click cross_bg_word_threshold_bound "../../coding/sgmse/experiments/kws_ten_word_cross_background_20261205/experiment_report.md#逐词阈值的可达上界"
  cross_bg_word_threshold_bound --> ds_attenuation_shared_tail["旧衰减词尾敏感性 · 修订 11 条复议清单 · 假设区间宽至少 30 ms 仍净增 8/207"]
  ds_noise_attenuation_result -.-> ds_attenuation_shared_tail
  click ds_attenuation_shared_tail "../../coding/sgmse/experiments/kws_ten_word_ds_noise_attenuation_20261205/experiment_report.md#共享词尾的定向复算"
  ds_attenuation_shared_tail --> ds_attenuation_ref_audit["两套现有声学参考均零重叠 · 保留衰减结案"]
  ds_attenuation_ref_audit --> ds_stride20["原混音新增 20 ms 判决拍 · 对照复制旧分数 · 工程准备"]
  click ds_stride20 "../../coding/sgmse/experiments/kws_ten_word_ds_stride20_20261205/experiment_report.md"
  ds_stride20 --> ds_stride20_run["10:49 · 20 ms 中点三组已启动 · 两个时钟独立锁阈"]
  click ds_stride20_run "../../coding/sgmse/experiments/kws_ten_word_ds_stride20_20261205/experiment_report.md#冻结签发"
  ds_stride20_run --> ds_stride20_result["11:01 验收 · 两种时钟锁点均 1、1、0/207 · 重编码未达实节拍门槛"]
  click ds_stride20_result "../../coding/sgmse/experiments/kws_ten_word_ds_stride20_20261205/experiment_report.md#正式结果"
  ds_stride20_result --> ds_relative_age["同一发音的相对词尾时间监督 · 开发五组均 0/200 · 双复审结束固定配方"]
  click ds_relative_age "../../coding/sgmse/experiments/kws_ten_word_ds_relative_age_20261205/experiment_report.md"
  ds_attenuation_ref_audit --> ds_blind_tail["11 条关键干音盲判 · 净增 4/207 · 只覆盖一词"]
  click ds_blind_tail "../../coding/sgmse/experiments/kws_ten_word_ds_noise_attenuation_20261205/experiment_report.md#定向词尾盲判"
  ds_relative_age --> ds_boundary_action["同发音跨词尾边界排序 · Astra max 和 Sol max 复审 · 14:21 启动"]
  ds_blind_tail -.-> ds_boundary_action
  click ds_boundary_action "../low_snr_streaming_kws/uncertain_tail_action_design_20261205.md"
  ds_boundary_action --> ds_boundary_result["14:56 验收 · 两个时钟五组均 0/200 · 双复审结束固定配方"]
  click ds_boundary_result "../../coding/sgmse/experiments/kws_ten_word_ds_uncertain_tail_action_20261205/experiment_report.md"
  ds_boundary_result --> ds_absolute_tail["相邻拍绝对词尾对齐 · 锁点 0/200 · 双复审结束"]
  click ds_absolute_tail "../../coding/sgmse/experiments/kws_ten_word_ds_absolute_tail_agreement_20261205/experiment_report.md"
  ds_absolute_tail --> ds_public_protocol["MACR 2026 公开协议开发近似 · 16:04 启动三模型冻结回放"]
  click ds_public_protocol "../../coding/sgmse/experiments/kws_ten_word_public_protocol_20261205/readiness.md"
  ds_public_protocol --> ds_public_protocol_result["开发验收 · 宽窗锁点 4、0、1/300 · 双复审确认未达资格"]
  ds_public_protocol_result --> ds_public_long["官方验证折长流 · 混合条件 15、10、6/1,000 · 协议复核中"]:::open
  ds_public_long --> ordinary_timing_evidence["普通词峰值超出训练时刻覆盖 · 校准 8/14 · 开发 9/14"]:::evidence
  ordinary_timing_evidence -.-> ordinary_timing_fit["普通词截窗短训 · 17 对 14/1,000 · 固定配方归档"]
  click ordinary_timing_evidence "../low_snr_streaming_kws/primary_protocol_astra_max_20261206.md#普通词峰值与训练窗口的时刻覆盖"
  click ordinary_timing_fit "../../coding/sgmse/experiments/kws_ten_word_ordinary_timing_20261206/experiment_report.md"
  click ds_public_long "../../coding/sgmse/experiments/kws_ten_word_validation_paired_20261206/playback/run01/experiment_report.md"
  click ds_public_protocol_result "../../coding/sgmse/experiments/kws_ten_word_public_protocol_20261205/experiment_report.md"
  ds_public_protocol_result --> ds_public_window_result["同发音单窗 · 噪声造成跨词下降 · 干音增益未到差额门槛"]
  click ds_public_window_result "../../coding/sgmse/experiments/kws_ten_word_public_protocol_20261205/experiment_report.md#单窗诊断结果"
  ds_public_window_result --> ds_public_grid_parity["共同 40 毫秒到达格复验 · 三套模型各 96/96"]
  click ds_public_grid_parity "../../coding/sgmse/experiments/kws_ten_word_public_protocol_20261205/experiment_report.md#同一音频的固定到达格复验"
  ds_public_grid_parity --> ds_public_continuous_preparation["准备多事件训练流 · 同骨干逐拍交叉熵与词级 CTC"]
  ds_public_continuous_preparation --> ds_public_continuous_started["16:57 正式短训启动 · 每组 660 步 · 单卡三小时上限"]
  click ds_public_continuous_started "../../coding/sgmse/experiments/kws_ten_word_continuous_training_20261205/experiment_report.md#冻结签发"
  ds_public_continuous_started --> ds_public_continuous_recovered["17:01 短区间补标修复 · 核验 5,280 流后按原截止重启"]
  click ds_public_continuous_recovered "../../coding/sgmse/experiments/kws_ten_word_continuous_training_20261205/execution_recovery01/RECOVERY_RECEIPT.md"
  ds_public_continuous_recovered --> ds_public_continuous_result["17:03 完成 · 主锁点两组各 0/300"]
  click ds_public_continuous_result "../../coding/sgmse/experiments/kws_ten_word_continuous_training_20261205/experiment_report.md#开发结果"
  ds_public_continuous_result --> ds_public_event_followup["双复审支持普通 CE 起点 · 全模型续训已启动"]
  click ds_public_event_followup "../low_snr_streaming_kws/continuous_event_training_20261205.md#同起点全模型续训"
  ds_public_event_followup --> ds_public_event_result["全模型续训完成 · 单次监督混合 4/300、3 次未匹配 · 双复审结束固定配方"]
  click ds_public_event_result "../../coding/sgmse/experiments/kws_ten_word_event_window_20261205/experiment_report.md#正式开发结果"
  ds_public_event_result --> ds_public_balanced_paths["配平窗内监督及冷却路径 · 自适应净减一条 · 双复审结束配方"]
  click ds_public_balanced_paths "../../coding/sgmse/experiments/kws_ten_word_balanced_event_paths_20261205/experiment_report.md#双复审决定"
  ds_public_balanced_paths --> ds_public_onset_pool["词首条件池化 · 严格工作点无增益 · 双复审结束固定配方"]
  click ds_public_onset_pool "../../coding/sgmse/experiments/kws_ten_word_onset_pooling_20261205/experiment_report.md"
  ds_public_window_result --> ds_public_presence_weight["−5 dB 拒识加权 · 同起点三组全模型短训已签发"]
  click ds_public_presence_weight "../low_snr_streaming_kws/conditional_word_gate_design_20261205.md"
  ds_public_presence_weight --> ds_public_presence_result["三组严格锁点均 0/300 · 普通续训复现宽松少报 · 双复审结束配方"]
  click ds_public_presence_result "../../coding/sgmse/experiments/kws_ten_word_conditional_presence_20261205/experiment_report.md#双复审决定"
  ds_public_presence_result --> ds_public_end_notice["因果语音结束通知 · 确定尾后窗同额度 0/300 · 结束固定方案"]
  click ds_public_end_notice "../../coding/sgmse/experiments/kws_ten_word_causal_end_notice_20261205/experiment_report.md#正式开发结果"
  ds_public_end_notice --> ds_public_word_verifier["同通知双模型提名 · 按词核验 · 混合 3/300，−5 dB 0/300 · 双复审结束固定配方"]
  click ds_public_word_verifier "../../coding/sgmse/experiments/kws_ten_word_notice_word_verifier_20261205/experiment_report.md"
  ds_public_word_verifier --> ds_public_word_tail_evidence["词尾时序证据 · −5 dB TRAIN 106 条 · 双判读合格 1/106 对 · 未达 24 对短训材料门槛"]
  click ds_public_word_tail_evidence "../low_snr_streaming_kws/verifier_timing_design_sol_max_20261205.md"
  ds_public_word_tail_evidence --> ds_public_enhanced_recognizer["原混音通知接增强识词 · 开发三主臂均为 0/300 · 双复审结束固定配方"]
  click ds_public_enhanced_recognizer "../../coding/sgmse/experiments/kws_ten_word_enhanced_recognizer_20261205/result_review.md"
  ds_public_enhanced_recognizer -.-> ds_public_joint_enhancement["增强同时用于结束检测与识词 · 混合校准双增强锁为禁触发 · 按签发判据结束回放"]
  click ds_public_joint_enhancement "../../coding/sgmse/experiments/kws_ten_word_joint_enhanced_clock_20261205/experiment_report.md"
  ds_public_joint_enhancement --> ds_public_history_spectrum["逐带历史谱可靠度 · 四臂校准均锁为禁触发 · 双复审结束固定配方"]
  click ds_public_history_spectrum "../../coding/sgmse/experiments/kws_ten_word_history_spectrum_20261205/result_review.md"
  ds_public_history_spectrum --> ds_public_clock_attribution["同一模型跨服务时钟 · 24/300 由一条高分告警跨窗改变锁阈 · 双复审结束固定配方"]
  click ds_public_clock_attribution "../../coding/sgmse/experiments/kws_ten_word_clock_attribution_20261205/experiment_report.md"
  ds_public_clock_attribution -.-> ten_word_sustain["连续两拍同词越阈 · 与等等待单拍及五拍均值 · 混合 CAL 各 0/300 · 双复审结束固定配方"]
  click ten_word_sustain "../../coding/sgmse/experiments/kws_ten_word_sustain_cal_20261206/experiment_report.md"
  ds_public_clock_attribution --> ds_public_background_sources["训练背景原录音覆盖 · 15 对 30 个来源 · 各臂 660 步 · 开发均 0/300 · 双复审结束固定配方"]
  click ds_public_background_sources "../../coding/sgmse/experiments/kws_ten_word_background_sources_eval_recovery_20261206/experiment_report.md"
  cross_bg_started -.-> cross_bg_external_gain["普通对照若领先近期外部模型 · 复用训练前权重核对收益来源"]
  click cross_bg_external_gain "../../coding/sgmse/experiments/kws_ten_word_cross_background_20261205/experiment_report.md#外部收益的后续处置"
  counterfactual_completion --> counterfactual_design["Sol max 设计复核通过 · 四拍因果回放合成验收"]
  click counterfactual_design "../../coding/sgmse/experiments/kws_ten_word_counterfactual_completion_20261205/experiment_report.md"
  classDef open fill:#dbeafe,stroke:#2563eb,color:#172554,stroke-width:2px
  classDef keyOpen fill:#ede9fe,stroke:#6d28d9,color:#2e1065,stroke-width:4px
  classDef key fill:#ffedd5,stroke:#c2410c,color:#431407,stroke-width:2px
  ds_public_background_sources --> ds_frame_reuse["DS-KWS 固定旧音素帧首次估计 · 校准禁触发 · 双复审结束固定配方"]
  click ds_frame_reuse "../../coding/sgmse/experiments/kws_ten_word_ds_frame_reuse_20261206/experiment_report.md"
  ds_frame_reuse -.-> ds_completion_marker["共享完词标记 · 末音与标记按序配对 · CPU TRAIN 配对 45/332，门槛 60 · 双复审结束 CPU 配方"]
  click ds_completion_marker "../../coding/sgmse/experiments/kws_ten_word_ds_completion_marker_20261206/experiment_report.md"
  ds_completion_marker -.-> ds_completion_marker_l40s["共享完词标记 · L40S 单流批一 · TRAIN 配对 62/332，门槛 60 · 已完成 300 步短训 · 混合 DEV 1/300，固定 −5 dB 0/300 · 均零未匹配，与普通 DS 持平 · 双复审结束固定配方"]
  click ds_completion_marker_l40s "../../coding/sgmse/experiments/kws_ten_word_ds_completion_marker_l40s_20261206/experiment_report.md"
  ds_completion_marker_l40s -.-> ds_local_acoustic_order["最近 80 毫秒 PCM 局部顺序扰动 · 合成验收通过 · 实音止于预检 · 两折可比配对 1、0，门槛各 10 · 双复审结束固定配方"]
  click ds_local_acoustic_order "../../coding/sgmse/experiments/kws_ten_word_ds_local_acoustic_order_20261206/experiment_report.md#双复审决定"
  class natural_completion,natural_energy_anchor open
  class uav_followup keyOpen
  classDef evidence fill:#ccfbf1,stroke:#0f766e,color:#134e4a,stroke-width:2px
  class uav_match,early_identity_result,ds_noise_attenuation_result,ds_reference_window,ds_attenuation_shared_tail,ds_public_clock_attribution evidence
  class ds_public_history_spectrum key
  class ds_public_background_sources,ds_frame_reuse,ds_completion_marker,ds_completion_marker_l40s,ds_local_acoustic_order,ten_word_sustain key
```

连续流开发的主比较使用已见的 200 个目标。冻结词尾读出使用 40 个 TRAIN 目标作诊断，DS-KWS 末音分段与词首搜索使用另列的 207 个 TRAIN 留出目标作选型。同批留出结果继续用于筛选。各项告警口径详见正式报告。 [十词数据与协议](../low_snr_streaming_kws/README.md#十词近期主对照的重建口径) · [40 个目标的诊断](../../coding/sgmse/experiments/kws_ten_word_phone_endpoint_train_probe_20261205/experiment_report.md) · [207 个目标的两折设计](../../coding/sgmse/experiments/kws_ten_word_ds_start_marginal_20261205/experiment_report.md)

| 候选 | 提出依据和最近结果 |
| --- | --- |
| 困难竞争类分差 | 从同一公开 DS-CNN 浮点起点，提高真词相对最强竞争类的分差。候选和普通交叉熵均命中 0/200。 [提案及独立复核](../low_snr_streaming_kws/ten_word_signoff_sol_20261204.md) · [实验](../../coding/sgmse/experiments/kws_ten_word_workpoint_fit_20261204/experiment_report.md) · [Astra 复审](../low_snr_streaming_kws/ten_word_workpoint_route_astra_max_20261204.md) |
| 词尾前后拒识 | 要求词尾前后不合时窗拒报。三组均命中 0/200，候选真词曾排首位为 73/200，普通对照为 151/200。 [提案](../low_snr_streaming_kws/ten_word_workpoint_next_astra_max_20261204.md) · [实验](../../coding/sgmse/experiments/kws_ten_word_timing_fit_20261204/experiment_report.md) · [Astra 复审](../low_snr_streaming_kws/ten_word_timing_next_astra_max_20261204.md) |
| 短分数历史发报头 | 只用已到达的过去 200 毫秒分类分数训练何时发报。候选命中 1/200，三对照均为 0/200，低于净增五次及来源覆盖门槛。 [提案](../low_snr_streaming_kws/ten_word_timing_next_astra_max_20261204.md) · [实验](../../coding/sgmse/experiments/kws_ten_word_emission_head_fit_20261204/experiment_report.md) · [Astra 复审](../low_snr_streaming_kws/ten_word_emission_route_astra_max_20261204.md) |
| 词尾前后分差配对 | 在同一次发音中，让真词相对非口令与背景的分差在接近完成时提高。候选、均衡交叉熵各命中 3、2/200，未匹配 2、3 次。 [提案](../low_snr_streaming_kws/ten_word_rank_bottleneck_route_astra_max_20261204.md) · [实验](../../coding/sgmse/experiments/kws_ten_word_completion_pair_20261204/experiment_report.md) · [Astra 后续](../low_snr_streaming_kws/completion_arrival_contingency_astra_max_20261204.md) |
| 跨录音告警排序 | 用同批困难样本，拉开正确完成和实际错误告警的分差。候选、逐点对照各命中 5、7/200，未匹配 3、1 次。逐点组另与 2026 年旋翼噪声作者发布版在共同八词拟合流上比较，命中 6 对 0/160，各有一次未匹配。该比较沿用各自原生时钟，校准上限为十次未匹配，两折共享背景。Astra 事后将校准上限收紧到一次，逐点为 1/160、零未匹配。 该档为零确定窗命中。即使作者组同档为零，标称领先上界也只有一条，现有数据下优先推进十词。后续若已获准的共同八词材料能用相同发报时钟、严格工作点和充分目标覆盖检验来源分布，再复议这项外部比较。 [提案](../low_snr_streaming_kws/completion_arrival_contingency_astra_max_20261204.md) · [实验](../../coding/sgmse/experiments/kws_ten_word_alarm_ranking_20261204/experiment_report.md) · [Astra 复审](../low_snr_streaming_kws/alarm_ranking_route_astra_max_20261204.md) · [八词外部对照](../../coding/sgmse/experiments/kws_uav_eight_word_lock_fit_20261204/experiment_report.md#锁定折与拟合折的结果) · [校准额度复算](../low_snr_streaming_kws/candidate_advancement_process_astra_max_20261204.md#现行流程执行与误报判据抽查) |
| 真实位置的时频格监督 | 训练时以恢复对应位置后对真词分差的影响监督局部加权。真实位置、功率占比和打乱位置均命中 5/200，各 1 次未匹配。相同告警数下逐点底座命中 7/200。 [提案](../low_snr_streaming_kws/ten_word_discriminative_cells_20261204.md) · [实验](../../coding/sgmse/experiments/kws_ten_word_causal_cells_20261204/experiment_report.md) · [Astra 复审](../low_snr_streaming_kws/causal_cells_route_astra_max_20261204.md) |
| 正序音素 CTC | 12 月 4 日 MACR 的严格词尾回放发现真词很少排第一。用词典正序音素监督已有因果骨干，对照普通交叉熵和倒序。三组各续训 1,400 步，训练共 20 分 17 秒。三组在 607 个校准目标上均锁阈 1.00，拟合侧均按时命中 0/200、零未匹配告警。事后统一到零告警时普通、正序、倒序分别命中 1、0、1/200，真词曾居全类别首位为 104、93、92/200。正序未达相对两个对照净增至少 6 次的门槛。 [原提案](../low_snr_streaming_kws/macr_followup_astra_max_20261204.md) · [Sol 独立设计](../low_snr_streaming_kws/phone_order_ctc_design_sol_20261204.md) · [正式结果](../../coding/sgmse/experiments/kws_ten_word_phone_order_ctc_20261204/experiment_report.md#正式结果) · [Astra max 复审](../low_snr_streaming_kws/phone_order_ctc_route_astra_max_20261204.md) · [Sol max 独立复核](../low_snr_streaming_kws/phone_order_ctc_followup_sol_20261204.md) |
| 冻结 VAD 确认语音结束 | 12 月 4 日 Astra 提案。三路共用冻结分类器，比较固定等待、持续胜出及 FireRedVAD 语音结束通知。锁点均为 0/200、零未匹配告警。事后同给两次未匹配额度，最高为 8、8、5/200。拟合未晋级，实节拍已验。 [原提案](../low_snr_streaming_kws/phone_order_ctc_route_astra_max_20261204.md#一笔可以改变下一步的比较) · [正式结果](../../coding/sgmse/experiments/kws_ten_word_vad_endpoint_20261204/experiment_report.md#锁定工作点与拟合结果) |
| 120 毫秒声学历史发报头 | 12 月 4 日 Sol 提案。三路锁点均为 0/200、零未匹配，事后零未匹配均至多 1/200。实节拍各 0/20、零未匹配。双复审结束固定配方。 [原提案](../low_snr_streaming_kws/phone_order_ctc_followup_sol_20261204.md) · [验收与决定](../../coding/sgmse/experiments/kws_ten_word_acoustic_history_20261204/experiment_report.md#复审决定) |
| 完整词与缺末音前缀竞争 | 12 月 4 日 Astra 提案。用 DS-KWS 公开权重共享音素证据，对照普通完整词搜索及加入异词同长度前缀。三组共用 80 毫秒末音窗口。365 条已见拟合流上锁点均命中 0/200、零未匹配。事后同给一次未匹配额度，三组按普通、同词、异词顺序命中 2、1、2/200。40 条实节拍各命中 0/20、各零未匹配，耗时 22 分 18 秒。22:28 双复审结束固定配方。普通 DS 的 15 个补充提名随后完成冻结回放，未转为新增告警。 [提案与判据](../low_snr_streaming_kws/acoustic_history_route_astra_max_20261204.md#建议一次有界的词身份与末音比较) · [Sol 独立设计](../low_snr_streaming_kws/ds_completion_design_sol_20261204.md) · [双复审决定](../../coding/sgmse/experiments/kws_ten_word_ds_completion_20261204/experiment_report.md#双复审决定) · [冻结回放](../../coding/sgmse/experiments/kws_ten_word_ds_archived_timing_20261204/experiment_report.md) |
| 完全去参考背景 | 用两个冻结十词检查点比较原混音与保留原语音幅度的无背景输入。旧存档的两个模型在 76 个共同未排首位的发音中共同恢复 40 个。全流回放后，两模型去背景前后各自锁点均为 1/200，40 条中没有新增按时告警。排序模型在事后两次未匹配档从 5 到 12/200，双复审核实该阈值档在校准有 11 次同词早报，固定配方结束。 [双复审决定](../../coding/sgmse/experiments/kws_ten_word_full_alert_zero_background_20261204/experiment_report.md#双复审决定) · [全流读数](../../coding/sgmse/experiments/kws_ten_word_full_alert_zero_background_20261204/experiment_report.md#正式读数) [后续设计](../low_snr_streaming_kws/ten_word_score_calibration_design_sol_20261204.md#排期及两项结果各自决定的投入) |
| 训练侧词别分数校准 | 12 月 4 日 Astra 从原混音的词别阈值诊断提出。用冻结模型在训练音频上的各词错报分数分布换算置信度，对照全词共用分布和词名置换分布。事后同折逐词阈值有上界收益，直接移用校准折的十个阈值已显示误报和报时问题。Sol 已复核共用表和词名错配表的配对判据。23:43 完成，共用、正确、错配三路锁点命中 1、0、1/200，各零未匹配。共同零额度为 3、3、2/200，未过晋级线。 [正式实验](../../coding/sgmse/experiments/kws_ten_word_score_calibration_20261204/experiment_report.md) · [Astra 依据](../low_snr_streaming_kws/ten_word_full_alert_background_route_astra_max_20261204.md) · [Sol 设计](../low_snr_streaming_kws/ten_word_score_calibration_design_sol_20261204.md) |
| DS-KWS-M2 声学核验 | 原 DS 整词在标称窗及时提名 102/200。12 月 5 日 00:20 完成同流回放，直接发报、正确词查询和等音素数错词查询的锁点均为 0/200、零未匹配。拟合折事后最多一次未匹配时为 2、0、0/200，使用共同发布时钟仍相同。 [Astra Max 提案](../low_snr_streaming_kws/ten_word_score_calibration_route_astra_max_20261204.md) · [正式决定](../../coding/sgmse/experiments/kws_ten_word_ds_m2_stream_20261204/experiment_report.md#双复审决定) |
| DS 与普通分类器同词筛选 | 12 月 5 日 Astra 提出。按 DS 发报时最近完成的分类器结果，比较同词、任意口令和固定错词筛选。同词与任意口令在锁点同为 1/200、零未匹配，且命中同一条。双复审后结束固定配方。 [提案](../low_snr_streaming_kws/ds_m2_result_route_astra_max_20261205.md#下一次有界检验) · [实验与决定](../../coding/sgmse/experiments/kws_ten_word_ds_ce_agreement_20261205/experiment_report.md#双复审决定) |
| 池化前的逐帧词别分差 | 三路读出和两路直接发报在同一批 200 个已见 −5 dB 目标上锁点均为 0 条，均零未匹配。事后共同零额度下，有序组对排序、池化后历史和同暖机直接组净增 2、3、2 条，低于各 6 条的门槛。相对同输入 MACR 本地重建锁点净增也为零。完整短训用时 49.652 秒，双复审结束固定配方。 [提案](../low_snr_streaming_kws/ds_ce_agreement_route_astra_max_20261205.md#下一笔有界检验) · [独立设计](../low_snr_streaming_kws/ce_frame_margin_design_sol_20261205.md) · [双复审决定](../../coding/sgmse/experiments/kws_ten_word_ce_frame_margin_20261205/experiment_report.md#双复审决定) |
| 被拒识的同词提名 | 普通分类器首选其他词、第二名与音素模型同词时，相对原首选同词门增加确定窗覆盖 10/200 条，来自 10 人、7 个原背景。原音素分差无新增实际命中，泛拒识分数也只保留原有的 1/200。零训练回放中，五组锁点均命中同一条，候选在共同零未匹配下为 1/200，固定错词为 2/200。 [正式结果](../../coding/sgmse/experiments/kws_ten_word_ds_ce_second_20261205/experiment_report.md#正式读数) [签发](../../coding/sgmse/experiments/kws_ten_word_ds_ce_second_20261205/execution_signoff.md) [Astra 提案](../low_snr_streaming_kws/ce_frame_margin_route_astra_max_20261205.md#下一次最小比较) · [Sol max 复算与判据](../low_snr_streaming_kws/ds_ce_unknown_design_sol_20261205.md#尚可测的一次冻结前向) |
| 共享完词标记 | 在发布版 DS-KWS 的候选词末音之后 40–120 毫秒寻找完词证据。正序、解耦与倒排共用末音分值和标记分值。332 个不同 TRAIN 干音中，48 个有合法按时弱标记，45 个同时具备确定错时提名。预设至少 60 个，本轮止于资格，双复审结束 CPU 配方。L40S 实音资格得到 62/332 对，覆盖十词、43 人和 15 个原背景，已完成 300 步短训。同流 CAL 首次在普通 DS-KWS 分数核验处终止。恢复回放以及条件 DEV 已完成。两套发布时钟下，混合 DEV 有序组和普通 DS 及全部匹配读出均命中 1/300，固定 −5 dB DEV 均命中 0/300，两套 DEV 均零未匹配。Astra max 与 Sol max 双复审后结束该 145 参数共享标记与末音后 40–120 毫秒绑定的固定配方。优先核实全频背景检索在独立 stop 上的复验材料。Astra 的十词局部声学顺序假设已交 Sol max 独立设计复核。 [Astra max 路线复审](../low_snr_streaming_kws/ds_completion_marker_l40s_development_astra_max_20261206.md) [恢复说明](../../coding/sgmse/experiments/kws_ten_word_ds_completion_marker_l40s_20261206/eval_recovery_report.md) [执行与判据](../../coding/sgmse/experiments/kws_ten_word_ds_completion_marker_20261206/experiment_report.md) |

### 跨领域预研与附带验证

```mermaid
flowchart TD
  warm["12-03 · 跨领域预研"] --> adapt["域适应 · 逐频带历史噪声预适应"]
  adapt --> phase["同源／异源／重置／持续平滑 · 固定配方收口"]
  warm --> speech["语音增强 · 真实位置时频格监督与频带内时间分支 · 已试"]
  speech -.-> spp["混音选取时频格 · 同频近邻等幅恢复 · 混音中心对原混音净增 0/332 · 双复审结束固定配方"]
  click spp "../../coding/sgmse/experiments/kws_ten_word_mixed_cells_20261206/experiment_report.md"
  warm --> mask["听觉掩蔽 · 相邻与分散等能量验证 · 均 0/332"]
  click mask "../../coding/sgmse/experiments/kws_ten_word_contiguous_cells_20261205/experiment_report.md#正式结果"
  warm -.-> norm["部分卷积 · 分轨真值与冻结识词器 · 211/332 对共用增益 203/332 · 固定配方收口"]
  click norm "../../coding/sgmse/experiments/kws_ten_word_partial_conv_20261206/run01/metrics.json"
  norm -.-> norm_mix["单路混音可靠度预测 · 4,192 参数 · 300 步留出验证 · 倒分母误差未达线 · 固定配方收口"]
  click norm_mix "../../coding/sgmse/experiments/kws_ten_word_partial_conv_mix_head_20261206/run01/metrics.json"
  warm -.-> sustain["连续事件检测 · 连续两拍同词越阈 · 见十词主图"]
  click sustain "#十词-5-db-从按时发报到真词排序"
  warm -.-> natural["自然连续语音 · 完整词与词内串 · DS-KWS 八句回放 · 两锁点均无告警"]
  endpoint["前半秒历史门控复审 · 词尾定位及同词回放"] -.-> completion["词完成时间分支 · 未收口 · 有条件提案"]
  once["一次发报监督"] -.-> uniform["均匀晚报权重对照 · 未触发"]
  prefix["同次干净前缀监督"] -.-> mixed["同混音教师对照 · 未触发"]
  pairing["词尾前后分差配对"] -.-> different["同词异发音对照 · 未触发"]
  classDef open fill:#dbeafe,stroke:#2563eb,color:#172554,stroke-width:2px
  class completion,natural open
  class norm key
  norm_mix -.-> norm_history["用历史混音估计本拍总增益 · 16/120 对共用增益 15、原声 29 · 未晋级 · 固定配方收口"]
  click norm_history "../../coding/sgmse/experiments/kws_ten_word_partial_conv_history_gain_20261206/run01/metrics.json"
  class norm_mix key
  class norm_history key
  norm_history -.-> polarity_pair["正反极性分轨对照 · 锁阈命中 3/120 · 双复审后结束固定配方"]
  click polarity_pair "../../coding/sgmse/experiments/kws_ten_word_mixture_cross_term_20261206/experiment_report.md"
  class polarity_pair key
  polarity_pair -.-> paired_level["双电平匹配短训 · 混合 DEV 各 1/300、两次未匹配 · 固定 −5 dB 确定尾后均 0/300 · 未达晋级线，双复审结束固定配方"]
  click paired_level "../../coding/sgmse/experiments/kws_ten_word_paired_input_level_20261206/experiment_report.md"
  class paired_level key
  paired_level -.-> ctc_exit["DS-KWS CTC 末音退出区间 · 关键候选 · 混合 DEV 各 2/300 · 固定 −5 dB 各 0/300 · 双复审结束固定配方"]
  click ctc_exit "../../coding/sgmse/experiments/kws_ten_word_ds_ctc_exit_20261206/experiment_report.md"
  ctc_exit -.-> ctc_exit_rerank["关键候选 · 保留 Viterbi 提名的末音退出重评分 · 混合 DEV 1/300、零宽窗未匹配 · 固定 −5 dB 0/300 · 未达晋级线，双复审结束固定配方"]
  click ctc_exit_rerank "../../coding/sgmse/experiments/kws_ten_word_ds_viterbi_exit_rerank_20261206/experiment_report.md"
  ctc_exit_rerank -.-> latest_pcm_tail["关键候选 · 用最新 35 毫秒已到达混音判断词尾 · 固定 −5 dB 阈前机会估计 75 → 105/300 · 三个头各完成 600 步 · 校准严格 0/300 · 逐词复算仅同一发音 · 双复审结束固定配方"]
  click latest_pcm_tail "../../coding/sgmse/experiments/kws_ten_word_ds_latest_pcm_tail_20261206/experiment_report.md#双复审决定"
  ctc_exit_rerank --> ds_cal_late_alert["旧发布版校准 · 两种噪声条件降阈后首次未匹配均为正确词迟报"]
  ds_cal_late_alert -.-> latest_pcm_tail
  click ds_cal_late_alert "../../coding/sgmse/experiments/kws_ten_word_ds_latest_pcm_tail_20261206/experiment_report.md#旧发布版的校准阈值诊断"
  class ds_cal_late_alert evidence
  classDef evidence fill:#ccfbf1,stroke:#0f766e,color:#134e4a,stroke-width:2px
  class ctc_exit,ctc_exit_rerank key
  class latest_pcm_tail key
  classDef keyOpen fill:#ede9fe,stroke:#6d28d9,color:#2e1065,stroke-width:4px
  classDef key fill:#ffedd5,stroke:#c2410c,color:#431407,stroke-width:2px
  spp -.-> ds_phone_distill["DS-KWS 干音逐帧音素蒸馏 · 对照取消音素与时间对应 · 三臂各完成 600 步 · 混合 CAL 零未匹配时锁为禁发 · 0/300 · 双复审结束固定配方"]
  click ds_phone_distill "../low_snr_streaming_kws/ds_phoneme_distill_result_astra_max_20261206.md"
  class ds_phone_distill key
  class spp,sustain key
```

| 候选或附带验证 | 提出依据和当前状态 |
| --- | --- |
| 逐频带历史噪声预适应 | 借鉴域适应，在当前窗前固定逐带背景统计。−5 dB 冻结实验中同源、异源、重置、持续平滑均按时命中 0/36。声级和相位诊断后，固定方案未获跨背景短训资格。 [原提案](../../coding/sgmse/research_memos/speech_ai_opportunities_20261124/streaming_low_snr_kws_cross_domain_warmup_20261203.md) · [实验](../../coding/sgmse/experiments/kws_background_history_fit_20261204/experiment_report.md) · [声级相位补测](../../coding/sgmse/experiments/kws_gain_phase_probe_20261204/experiment_report.md) · [Astra 复审](../low_snr_streaming_kws/new_train_history_route_astra_max_20261204.md) |
| 按词判别价值识别可靠时频区域 | 原预研拟在等面积、等原混音能量下，比较恢复高语音存在概率的时频格与近邻格对真词分差的影响。粗时频增益和真实位置教师均已短训，Astra max 提议新增纯混音选格和同频等幅近邻配对，并检验是否改善按时真词相对同词错时与普通词高分的排序。正式实音诊断未过资格，相对原混音、同频前邻和后邻的净增为 0、+4、+4/332，双复审结束两种单格等幅恢复配方。 [Astra max 路线复审](../low_snr_streaming_kws/mixed_cells_result_astra_max_20261206.md) · [Sol max 独立复算](../low_snr_streaming_kws/mixed_cells_result_sol_max_20261206.md)。 [实音结果](../../coding/sgmse/experiments/kws_ten_word_mixed_cells_20261206/experiment_report.md) · [冻结设计](../low_snr_streaming_kws/mixed_cells_design_sol_max_20261206.md) · [新提案](../low_snr_streaming_kws/ten_word_sustain_result_astra_max_20261206.md) · [原预研](../../coding/sgmse/research_memos/speech_ai_opportunities_20261124/streaming_low_snr_kws_cross_domain_warmup_20261203.md#语音增强哪一种有语音值得传给识别器) · [专题现状](../low_snr_streaming_kws/README.md#其余预研构想) |
| 保留连续短时线索 | 借鉴听觉掩蔽。已匹配面积、能量和频带分布，比较相邻与分散布局。109 个合格口令原件上，两种布局各有 76 条真词居首。主板 332 个口令上，原混音与两个布局在历史阈值下均零按时命中。双复审后结束该固定布局。 [原预研](../../coding/sgmse/research_memos/speech_ai_opportunities_20261124/streaming_low_snr_kws_cross_domain_warmup_20261203.md#听觉掩蔽剩余线索的位置和覆盖) · [正式结果与双复审](../../coding/sgmse/experiments/kws_ten_word_contiguous_cells_20261205/experiment_report.md#正式结果) |
| 可靠度归一化分母 | TRAIN 回放 211/332，相对原声、固定分母、共用增益和错位分母净增 43、16、8、28 条。普通词保护未通过，冻结配方未达晋级线，冻结直插配方经双复审收口，单路混音固定预测配方同样收口。后续换背景验证中，历史混音总增益配方相对同拍共用增益仅净增 1/120，且触及普通词与纯背景保护，双复审后收口。 [后续评分](../../coding/sgmse/experiments/kws_ten_word_partial_conv_history_gain_20261206/run01/metrics.json) [Astra max 原案](../low_snr_streaming_kws/ds_phoneme_distill_result_astra_max_20261206.md#下一项十词比较) · [Sol max 设计复核](../low_snr_streaming_kws/partial_conv_design_sol_max_20261206.md) · [实验评分](../../coding/sgmse/experiments/kws_ten_word_partial_conv_20261206/run01/metrics.json) |
| 持续越阈 | 借鉴连续事件检测。原计划在同一逐帧分数上，与相同时长的因果平滑等误报比较。第 80 轮 CE 的两拍越阈、等等待单拍和五拍均值在混合校准均锁为禁触发，严格命中各 0/300，双复审结束固定配方。 [实验报告](../../coding/sgmse/experiments/kws_ten_word_sustain_cal_20261206/experiment_report.md) · [冻结设计](../low_snr_streaming_kws/ten_word_sustain_design_sol_max_20261206.md) · [原预研](../../coding/sgmse/research_memos/speech_ai_opportunities_20261124/streaming_low_snr_kws_cross_domain_warmup_20261203.md#连续声音事件检测一个误触占几帧会响几次) · [Astra 复审](../low_snr_streaming_kws/post_gain_phase_route_astra_max_20261204.md#其他预研候选的优先级) |
| 完整词与词内音素串 | 已盘点 94 句 LibriSpeech TRAIN，`up` 有 6 个完整词和 16 个词内提名。冻结 DS-KWS 在八句原音的两锁点均为 0/4 整词按时、0/4 局部词内告警，八句均有阈前提名。 [原句回放](../../coding/sgmse/experiments/kws_ten_word_ds_natural_nested_20261206/experiment_report.md) · [材料筛查](../../coding/sgmse/experiments/librispeech_nested_word_train_preflight_20261201/experiment_report.md) · [Astra 复审](../low_snr_streaming_kws/post_gain_phase_route_astra_max_20261204.md#其他预研候选的优先级) |
| 词完成时间分支 | 前半秒历史门控复审提出，先核词尾定位、同词重复和真实连说。只有计时与重复问题仍在、对照能接住真实双词时，才考虑启动该分支的短训。 [原复审和触发条件](../low_snr_streaming_kws/history-fit-run01/route_astra_max.md) · [词尾回放](../../coding/sgmse/experiments/imkws_endpoint_replay_20261203/experiment_report.md) |
| 均匀晚报权重、同混音教师、同词异发音 | 分别是一次发报、同次干净前缀和词尾前后配对晋级后的附带对照。三项首轮均未过各自晋级条件。 [一次发报与干净前缀](../low_snr_streaming_kws/README.md#其余预研构想) · [词尾配对报告](../../coding/sgmse/experiments/kws_ten_word_completion_pair_20261204/experiment_report.md) |
