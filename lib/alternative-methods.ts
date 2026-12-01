import type { MultiMethodResult } from "@/lib/math-schema";
import { exampleById } from "@/lib/examples";

export function exampleMethods(id: string): MultiMethodResult | null {
  const solution = exampleById[id];
  if (!solution) return null;
  const alternatives = {
    "example-triple-integral": {
      name: "三棱锥体积公式", idea: "以 xy 平面上的三角形为底，直接计算底面积与垂直高度。",
      applicability: "该区域是平面围成的三棱锥。",
      steps: [
        { id: "alt-v", title: "计算底面积与高度", explanation: "平面与三条坐标轴的交点分别为 (1,0,0)、(0,1,0) 和 (0,0,1)。底面是两条直角边长均为 1 的三角形，高等于顶点 (0,0,1) 到 xy 平面的距离 1。", formulas: ["S=\\frac12,\\quad h=1,\\quad V=\\frac13Sh=\\frac16"], basis: "棱锥体积公式", visualLayerIds: ["solid"] },
        { id: "alt-v-bounds", title: "在图上标出积分上下限", explanation: "底面的斜边满足 x+y=1，所以固定 x 后，y 从 0 变化到 1−x。对底面任一点 (x,y)，竖线从底面 z=0 到斜面 z=1−x−y。", formulas: ["0\\le x\\le1,\\quad 0\\le y\\le1-x,\\quad 0\\le z\\le1-x-y", "V=\\int_0^1\\int_0^{1-x}\\int_0^{1-x-y}1\\,dz\\,dy\\,dx"], basis: "底面投影与平面方程", visualLayerIds: ["projection", "roof"] },
      ],
    },
    "example-quadratic": { name: "求根公式与顶点公式", idea: "直接使用二次函数的系数计算零点、对称轴与顶点。", applicability: "适用于 a 不为零的二次函数。实根存在需要判别式不小于零。", steps: [{ id: "alt-q", title: "代入系数公式", explanation: "a=1，b=-4，c=3。求得实根 1 和 3，所以曲线在这两处与 x 轴相交。顶点横坐标为 2，代回函数得纵坐标 -1。由于 a>0，图像开口向上并关于 x=2 对称。", formulas: ["\\Delta=b^2-4ac=4", "x=\\frac{-b\\pm\\sqrt{\\Delta}}{2a}=2\\pm1", "x_V=-\\frac{b}{2a}=2,\\quad y_V=f(2)=-1"], basis: "求根公式与顶点公式", visualLayerIds: ["curve", "vertex", "zeros", "axis"] }] },
    "example-derivative": {
      name: "二阶导数判别", idea: "先找驻点，再用二阶导数判定极值。",
      applicability: "函数在驻点处二阶可导，且驻点处二阶导数不为零。",
      steps: [
        { id: "alt-d", title: "用二阶导数判断驻点", explanation: "先令一阶导数为零，得到 x=±1。在 -1 处二阶导数为负，对应局部极大值。在 1 处二阶导数为正，对应局部极小值。", formulas: ["f'(x)=3x^2-3=0\\implies x=\\pm1", "f''(x)=6x,\\quad f''(-1)=-6<0,\\quad f''(1)=6>0", "f(-1)=2,\\qquad f(1)=-2"], basis: "二阶导数极值判别法", visualLayerIds: ["function", "critical"] },
        { id: "alt-d-tangent", title: "根据斜率观察切线方向", explanation: "当切点 t 位于两个驻点之间，斜率为负。移到区间之外，斜率转为正。两个驻点的切线都是水平的。", formulas: ["y=(3t^2-3)(x-t)+t^3-3t"], basis: "导数等于切线斜率", visualLayerIds: ["function", "tangent", "moving-point"] },
      ],
    },
    "example-integral": { name: "平移后利用对称性", idea: "以区间中点为原点，把抛物线化为偶函数。", applicability: "积分区间关于中点对称，且平移后的被积函数为偶函数。", steps: [{ id: "alt-i", title: "平移坐标并计算一半面积", explanation: "令 u=x−1，积分区间变成 [-1,1]。函数 1−u² 在该区间非负，并且关于 u=0 对称，所以原曲线与 x 轴围成的面积等于这一侧面积的两倍。", formulas: ["2x-x^2=1-(x-1)^2=1-u^2", "\\int_{-1}^1(1-u^2)\\,du=2\\int_0^1(1-u^2)\\,du=\\frac43"], basis: "变量代换与偶函数积分性质", visualLayerIds: ["integrand", "area", "bounds"] }] },
  };
  const alternative = alternatives[id as keyof typeof alternatives];
  if (!alternative) return null;
  return { methods: [
    { name: "原解析方法", idea: solution.steps[0].explanation, applicability: solution.steps.map((step) => step.basis).join("、"), steps: solution.steps, answerLatex: solution.finalAnswerLatex },
    { ...alternative, answerLatex: solution.finalAnswerLatex },
  ], comparison: "两种方法的结论一致。原方法更适合解释推理过程，另一方法提供独立验证；选择方法时应先确认其适用条件。" };
}
