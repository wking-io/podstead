import { DryDrawing } from "./dry-drawing.js";
import { lettering } from "../engine/lettering.js";

const githubPath =
  "M41.4395 69.3848C28.8066 67.8535 19.9062 58.7617 19.9062 46.9902C19.9062 42.2051 21.6289 37.0371 24.5 33.5918C23.2559 30.4336 23.4473 23.7344 24.8828 20.959C28.7109 20.4805 33.8789 22.4902 36.9414 25.2656C40.5781 24.1172 44.4062 23.543 49.0957 23.543C53.7852 23.543 57.6133 24.1172 61.0586 25.1699C64.0254 22.4902 69.2891 20.4805 73.1172 20.959C74.457 23.543 74.6484 30.2422 73.4043 33.4961C76.4668 37.1328 78.0937 42.0137 78.0937 46.9902C78.0937 58.7617 69.1934 67.6621 56.3691 69.2891C59.623 71.3945 61.8242 75.9883 61.8242 81.252L61.8242 91.2051C61.8242 94.0762 64.2168 95.7031 67.0879 94.5547C84.4102 87.9512 98 70.6289 98 49.1914C98 22.1074 75.9883 6.69539e-07 48.9043 4.309e-07C21.8203 1.92261e-07 -1.9479e-07 22.1074 -4.3343e-07 49.1914C-6.20631e-07 70.4375 13.4941 88.0469 31.6777 94.6504C34.2617 95.6074 36.75 93.8848 36.75 91.3008L36.75 83.6445C35.4102 84.2188 33.6875 84.6016 32.1562 84.6016C25.8398 84.6016 22.1074 81.1563 19.4277 74.7441C18.375 72.1602 17.2266 70.6289 15.0254 70.3418C13.877 70.2461 13.4941 69.7676 13.4941 69.1934C13.4941 68.0449 15.4082 67.1836 17.3223 67.1836C20.0977 67.1836 22.4902 68.9063 24.9785 72.4473C26.8926 75.2227 28.9023 76.4668 31.2949 76.4668C33.6875 76.4668 35.2187 75.6055 37.4199 73.4043C39.0469 71.7773 40.291 70.3418 41.4395 69.3848Z";

export function githubIcon() {
  const drawing = new DryDrawing("navigation/github", 3);
  drawing.group({ x: 11, y: 11, scale: 0.8 }, (pen) => {
    pen.ink("silhouette", githubPath);
  });

  return { width: 300, height: 300, marks: drawing.marks };
}

export function docsIcon() {
  const drawing = new DryDrawing("navigation/docs", 3);
  drawing.ink(
    "cover",
    "M10 25 C25 18 39 21 50 30 C61 20 77 16 90 20 L90 78 C73 74 61 79 50 86 C38 78 23 76 10 81 Z",
  );
  drawing.outlinedPath(
    "pages",
    "M50 25 C39 16 25 13 13 18 L13 71 C27 66 39 70 50 78 C62 69 75 66 87 69 L87 15 C73 13 61 17 50 25 Z",
  );
  drawing.path("spine", "M50 26 C49 42 51 61 50 77");
  drawing.path("left-line-1", "M22 33 C28 31 34 33 41 37");
  drawing.path("left-line-2", "M22 46 C28 44 35 47 40 50");
  drawing.path("right-line-1", "M60 35 C66 31 72 29 79 30");
  drawing.path("right-line-2", "M60 48 C66 44 72 43 79 43");

  return { width: 300, height: 300, marks: drawing.marks };
}

function label(text, width, tracking = 0.12) {
  return {
    width,
    height: 110,
    marks: lettering(text, {
      id: `navigation/label/${text}`,
      x: width / 2,
      y: 19,
      size: 72,
      tracking,
      align: "center",
      width: 7.5,
      seed: "navigation-labels",
      looseness: 0.9,
    }).map((mark) => ({ ...mark, width: 7.5, uniform: true })),
  };
}

export function sourceLabel() {
  return label("Source", 390);
}

export function docsLabel() {
  return label("Docs", 270);
}

export function footerCopyright(year) {
  return label(`Podstead © ${year}`, 840, 0.08);
}

export function footerDivider() {
  const drawing = new DryDrawing("footer/divider", 1.2);
  drawing.path("line", "M2 6 C89 5.4 168 6.8 246 6 C335 5.5 408 6.6 478 5.8");

  return { width: 1440, height: 36, marks: drawing.marks };
}

export function pencilToggleFill() {
  const drawing = new DryDrawing("pencil/toggle");
  drawing.ink(
    "fill",
    "M9 2 C17 1.7 26 1.8 34 2 C39 2 42 4 42 9 L42 34 C42 39 40 42 35 42 C26 42.4 17 42.3 9 42 C4 42 2 40 2 35 L2 10 C2 5 4 2 9 2 Z",
  );

  return { width: 132, height: 132, marks: drawing.marks };
}
