# 首页公式背景

首页使用固定在视口中的静态公式圆环。背景保留浅色和深色主题配色，以及针对手机的尺寸调整。公式涵盖微积分、线性代数和概率统计。

## 实现位置

- `components/home-formula-background.tsx` 绘制 12 个 SVG 公式圆环。
- `components/home-formula-background.css` 控制固定定位、主题配色和中心淡化。
- `components/home-feature-gallery.tsx` 以响应式网格显示四张学习工具预览卡片。

运行 `npm run dev` 后打开 `http://localhost:5173/`，滚动页面检查公式圆环的位置和角度。首页的组件测试覆盖背景和各预览卡片的入口。
