import type { SolveResult } from "@/lib/math-schema";

export const examples: SolveResult[] = [
  {
    id: "example-quadratic",
    normalizedQuestion: "求函数 f(x)=x²-4x+3 的零点、顶点，并结合图像说明。",
    subject: "高等数学",
    questionType: "二次函数",
    topics: ["二次函数", "配方法", "函数零点"],
    difficulty: "基础",
    status: "solved",
    steps: [
      { id: "q1", visualFocus: "沿绿线从左向右看，曲线先下降再上升。最低处和与横轴的交点分别对应接下来要找的顶点与零点。", title: "识别函数结构", explanation: "这是开口向上的二次函数。先分别用配方法和因式分解寻找顶点与零点。", formulas: ["f(x)=x^2-4x+3"], basis: "二次函数的一般形式", visualLayerIds: ["curve"] },
      { id: "q2", visualFocus: "对照顶点标记与完全平方式。平方项为零时，横坐标是 2，纵坐标是 −1。", title: "配方求顶点", explanation: "把前两项配成完全平方，可直接读出对称轴和顶点坐标。", formulas: ["f(x)=(x-2)^2-1"], basis: "完全平方公式", commonMistake: "常见错误是展开 (x-2)² 时漏掉常数 4。", visualLayerIds: ["curve", "vertex"] },
      { id: "q3", visualFocus: "沿横轴找两个交点。交点的纵坐标是 0，横坐标对应两个因式给出的根。", title: "因式分解求零点", explanation: "令函数值为零并因式分解，两个因子分别为零。", formulas: ["x^2-4x+3=(x-1)(x-3)=0", "x_1=1,\\quad x_2=3"], basis: "零乘积定理", visualLayerIds: ["curve", "zeros"] },
      { id: "q4", visualFocus: "比较对称轴两侧到轴等距的位置。两个零点围绕 x = 2 对称，顶点就在轴上。", title: "结合图像验证", explanation: "图像关于 x=2 对称，在 (2,-1) 处取得最小值，并与 x 轴交于 x=1 和 x=3。", formulas: ["\\text{顶点 }(2,-1)", "\\text{对称轴 }x=2"], basis: "函数图像的几何性质", visualLayerIds: ["curve", "vertex", "zeros", "axis"] },
    ],
    finalAnswerLatex: "x_1=1,\\ x_2=3;\\quad \\text{顶点}(2,-1),\\ \\text{对称轴 }x=2",
    commonMistakes: ["配方时常数项计算错误", "把顶点横坐标误写成 -2", "求出零点后未说明图像交点"],
    limitations: [],
    visualization: {
      kind: "cartesian", title: "二次函数的零点与顶点", xLabel: "x", yLabel: "f(x)", xDomain: [-2, 6], yDomain: [-5, 10],
      parameters: [],
      layers: [
        { id: "curve", label: "函数曲线", type: "function", expression: "x^2-4*x+3", color: "#22d3ee" },
        { id: "axis", label: "对称轴", type: "line", x: [2, 2], y: [-5, 10], color: "#94a3b8", dashed: true },
        { id: "vertex", label: "顶点", type: "points", x: [2], y: [-1], color: "#f59e0b" },
        { id: "zeros", label: "零点", type: "points", x: [1, 3], y: [0, 0], color: "#22d3ee" },
      ],
    },
  },
  {
    id: "example-derivative",
    normalizedQuestion: "求函数 f(x)=x³-3x 的极值点，并观察不同位置的切线变化。",
    subject: "高等数学", questionType: "导数与极值", topics: ["导数", "切线", "极值"], difficulty: "中等", status: "solved",
    steps: [
      { id: "d1", title: "求导", explanation: "对幂函数逐项求导，得到导函数。", formulas: ["f'(x)=3x^2-3"], basis: "幂函数求导法则", visualLayerIds: ["function"] },
      { id: "d2", title: "寻找驻点", explanation: "令导数为零，得到两个驻点横坐标。", formulas: ["3x^2-3=0", "x=\\pm1"], basis: "极值的必要条件", visualLayerIds: ["function", "critical"] },
      { id: "d3", title: "判断极值", explanation: "导数在 x=-1 两侧由正变负，为极大值；在 x=1 两侧由负变正，为极小值。", formulas: ["f(-1)=2", "f(1)=-2"], basis: "一阶导数符号变化", visualLayerIds: ["function", "critical"] },
      { id: "d4", title: "观察切线", explanation: "移动切点 t，切线斜率等于 f'(t)。在驻点处斜率为零。", formulas: ["y=f'(t)(x-t)+f(t)"], basis: "导数的几何意义", visualLayerIds: ["function", "tangent", "moving-point"] },
    ],
    finalAnswerLatex: "\\text{极大值点 }(-1,2),\\quad \\text{极小值点 }(1,-2)",
    commonMistakes: ["只求出驻点但没有判断极大或极小", "把 f'(x) 的零点当作函数零点"], limitations: [],
    visualization: {
      kind: "cartesian", title: "函数与动态切线", xLabel: "x", yLabel: "y", xDomain: [-3, 3], yDomain: [-8, 8],
      parameters: [{ key: "t", label: "切点 t", min: -2, max: 2, step: 0.1, defaultValue: 0 }],
      interactiveParameters: [{ key: "t", reason: "观察不同位置的切线及其斜率", sourceQuote: "观察不同位置的切线变化" }],
      layers: [
        { id: "function", label: "f(x)", type: "function", expression: "x^3-3*x", color: "#22d3ee" },
        { id: "tangent", label: "切线", type: "function", expression: "(3*t^2-3)*(x-t)+(t^3-3*t)", color: "#f59e0b" },
        { id: "critical", label: "极值点", type: "points", x: [-1, 1], y: [2, -2], color: "#a78bfa" },
        { id: "moving-point", label: "当前切点", type: "points", xExpressions: ["t"], yExpressions: ["t^3-3*t"], color: "#f59e0b" },
      ],
    },
  },
  {
    id: "example-integral",
    normalizedQuestion: "计算定积分 ∫₀²(2x-x²)dx，并用图像解释其几何意义。",
    subject: "高等数学", questionType: "定积分", topics: ["定积分", "原函数", "几何面积"], difficulty: "基础", status: "solved",
    steps: [
      { id: "i1", title: "确认积分区间", explanation: "函数在 [0,2] 上不小于零，因此定积分等于曲线与 x 轴围成的面积。", formulas: ["f(x)=2x-x^2=x(2-x)\\ge 0"], basis: "定积分的几何意义", visualLayerIds: ["integrand"] },
      { id: "i2", title: "求原函数", explanation: "使用幂函数积分公式逐项积分。", formulas: ["F(x)=x^2-\\frac{x^3}{3}"], basis: "牛顿—莱布尼茨公式", visualLayerIds: ["integrand", "area"] },
      { id: "i3", title: "代入上下限", explanation: "用上限处的原函数值减去下限处的原函数值。", formulas: ["F(2)-F(0)=4-\\frac{8}{3}=\\frac{4}{3}"], basis: "定积分计算公式", visualLayerIds: ["integrand", "area", "bounds"] },
    ],
    finalAnswerLatex: "\\int_0^2(2x-x^2)\\,dx=\\frac{4}{3}",
    commonMistakes: ["忘记用上限值减下限值", "把面积误写成负数", "积分后指数增加但没有除以新指数"], limitations: [],
    visualization: {
      kind: "cartesian", title: "定积分与面积", xLabel: "x", yLabel: "f(x)", xDomain: [-0.5, 2.5], yDomain: [-0.5, 1.5],
      parameters: [],
      layers: [
        { id: "integrand", label: "被积函数", type: "function", expression: "2*x-x^2", color: "#22d3ee" },
        { id: "area", label: "积分区域", type: "area", expression: "2*x-x^2", domain: [0, 2], color: "#f59e0b" },
        { id: "bounds", label: "积分端点", type: "points", x: [0, 2], y: [0, 0], color: "#f59e0b" },
      ],
    },
  },
  {
    id: "example-triple-integral",
    normalizedQuestion: "求第一卦限内由平面 x+y+z=1 与三个坐标平面围成的四面体体积，并用三维图解释三重积分上下限。",
    subject: "高等数学", questionType: "三重积分与体积", topics: ["三重积分", "积分区域", "空间立体"], difficulty: "中等", status: "solved",
    recommendedMode: "visual", explanationMode: "visual",
    modeReason: "空间边界与三重积分上下限可以逐步对应。",
    steps: [
      { id: "v1", visualFocus: "俯视底面。固定 x 后，沿 y 从坐标轴走到斜边，这段长度确定 y 的积分范围。", title: "确定底面投影", explanation: "先在 xy 平面上看立体的影子：x 和 y 均非负，且 x+y 不超过 1。固定 x 后，沿 y 方向从 0 走到斜边。", formulas: ["0\\le x\\le 1,\\qquad 0\\le y\\le 1-x"], basis: "向 xy 平面投影", visualLayerIds: ["projection"] },
      { id: "v2", visualFocus: "在底面移动 P，观察竖线从 z = 0 延伸到斜面。竖线的两个端点就是 z 的上下限。", title: "确定竖直边界", explanation: "固定底面上一点 (x,y)，竖直线段从 z=0 出发，在斜平面处结束。图中可以旋转观察底面和斜面。", formulas: ["0\\le z\\le 1-x-y"], basis: "由平面方程解出 z", visualLayerIds: ["projection", "roof"] },
      { id: "v3", visualFocus: "拖动切片滑块，比较不同位置的截面大小。沿 X 轴累加这些 yz 截面的面积，就是原积分的体积。", title: "计算体积", explanation: "先沿 z 累加得到竖直线段的长度，再对底面累加。先积 y 会得到 (1-x)²/2，最后对 x 积分。", formulas: ["V=\\int_0^1\\int_0^{1-x}\\int_0^{1-x-y}1\\,dz\\,dy\\,dx", "V=\\int_0^1\\frac{(1-x)^2}{2}\\,dx=\\frac16"], basis: "三重积分的几何意义", visualLayerIds: ["solid"] },
    ],
    finalAnswerLatex: "V=\\frac{1}{6}",
    commonMistakes: ["把三角形底面误写成单位正方形", "忘记内层 z 的上限同时依赖 x 和 y"], limitations: [],
    visualization: {
      kind: "space", title: "第一卦限四面体", xLabel: "x", yLabel: "y", xDomain: [0, 1], yDomain: [0, 1], zDomain: [0, 1], parameters: [],
      layers: [
        { id: "projection", label: "底面投影 z=0", type: "surface", expression: "0", yBounds: ["0", "1-x"], color: "#6366b8" },
        { id: "roof", label: "上边界 z=1-x-y", type: "surface", expression: "1-x-y", yBounds: ["0", "1-x"], color: "#df892d" },
        { id: "solid", label: "四面体积分区域", type: "solid", yBounds: ["0", "1-x"], zBounds: ["0", "1-x-y"], color: "#30866b" },
      ],
    },
  },
];

export const exampleById = Object.fromEntries(examples.map((example) => [example.id, example])) as Record<string, SolveResult>;
