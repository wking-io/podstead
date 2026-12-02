import { curve, ellipse } from "../engine/geometry.js";
import { pathContours } from "../engine/svg-path.js";
import { sinkLettering } from "./sink-lettering.js";
import { REAPER_LINE_WIDTH, REAPER_SETTINGS } from "./reaper.js";

export const SINK_SETTINGS = Object.freeze({
  ...REAPER_SETTINGS,
  seed: "SINK-028",
  grain: 1.35,
  textureScale: 3,
});

export function sink() {
  const marks = [];

  const add = (
    id,
    points,
    kind = "stroke",
    color = "#000000",
    closed = false,
  ) => {
    marks.push({
      id: `sink/${id}`,
      points,
      kind,
      color,
      closed,
      width: REAPER_LINE_WIDTH,
      tool: kind === "fill" ? "wax" : "carbon",
      ...(kind === "stroke" ? { uniform: true } : {}),
    });
  };

  const path = (id, d, kind = "stroke", color = "#000000") => {
    for (const [i, contour] of pathContours(d, 0.55).entries())
      {add(`${id}/${i}`, contour.points, kind, color, contour.closed);}
  };

  const shape = (id, d) => {
    path(`${id}/paper`, d, "fill", "paper");
    path(`${id}/edge`, d);
  };

  const flow = (id, points) => add(id, curve(points));
  const fill = (id, d) => path(id, d, "fill");

  shape(
    "apron",
    "M101 434 C229 511 416 620 553 710 C648 621 744 526 823 448 C825 501 823 577 831 624 C834 636 826 645 815 657 L580 893 C574 901 563 904 553 898 C399 806 241 706 132 630 C118 621 115 606 113 588 Z",
  );
  fill(
    "apron/under-rim",
    "M102 434 L553 709 L823 448 L823 471 C737 557 652 640 554 733 C401 638 236 542 104 459 Z",
  );
  fill(
    "apron/left-foot",
    "M114 571 C124 596 130 611 152 628 C272 707 416 801 554 878 L574 900 C568 903 560 902 553 898 C399 806 241 706 132 630 C118 621 115 606 113 588 Z",
  );
  fill(
    "apron/right-foot",
    "M827 572 C826 602 819 623 802 644 L580 873 L574 900 L815 657 C839 636 834 619 827 572 Z",
  );
  flow("apron/front-corner", [
    [553, 711],
    [556, 764],
    [562, 831],
    [574, 900],
  ]);

  shape(
    "rim",
    "M94 407 C194 343 307 276 394 222 C401 217 407 219 416 224 C540 282 709 357 831 421 C844 427 842 434 831 445 L564 713 C557 720 550 718 541 712 C394 623 228 522 91 432 C79 424 83 415 94 407 Z",
  );
  fill(
    "rim/front-lip",
    "M87 421 C228 511 402 614 552 707 L834 432 L831 445 L564 713 C557 720 550 718 541 712 C393 620 227 520 91 432 Z",
  );

  shape(
    "basin/opening",
    "M166 408 C229 365 329 304 394 269 C405 262 416 263 429 269 C526 314 664 377 758 426 C774 434 777 446 764 459 C711 516 619 605 566 656 C557 665 545 666 533 659 C412 588 267 502 167 435 C153 426 155 415 166 408 Z",
  );
  fill(
    "basin/left-shadow",
    "M166 408 C229 365 329 304 394 269 C405 262 415 263 429 269 L418 362 C379 374 301 418 242 458 L167 435 C152 425 156 415 166 408 Z",
  );
  fill(
    "basin/back-shadow",
    "M429 269 C526 314 664 377 758 426 C769 432 777 440 772 449 C675 414 529 366 418 362 Z",
  );
  shape(
    "basin/floor",
    "M256 451 C294 421 364 381 410 366 C421 362 431 365 445 369 C519 395 617 427 693 460 C709 467 710 478 698 491 C658 533 605 587 563 627 C554 635 543 634 531 627 C443 576 331 509 257 465 C249 460 249 456 256 451 Z",
  );
  fill(
    "basin/near-shadow",
    "M257 465 C331 509 443 576 531 627 C543 634 554 635 563 627 L566 656 C557 665 545 666 533 659 C413 589 267 502 167 435 C196 445 227 454 257 465 Z",
  );
  flow("basin/right-slope", [
    [698, 491],
    [735, 469],
    [765, 455],
  ]);

  add(
    "drain/outer",
    ellipse(508, 518, 31, 13, 0.37),
    "stroke",
    "#000000",
    true,
  );
  add("drain/dark", ellipse(508, 518, 18, 6, 0.37), "fill", "#000000", true);

  shape(
    "tap/base",
    "M607 328 C625 319 650 327 663 337 C678 348 667 359 650 357 C633 355 616 348 608 342 C602 338 601 332 607 328 Z",
  );
  fill(
    "tap/base-shadow",
    "M605 334 C623 349 648 352 669 347 C666 359 651 359 635 353 C618 349 609 345 605 334 Z",
  );
  shape(
    "tap/neck",
    "M616 337 C617 279 613 222 598 180 C580 132 542 98 501 84 C467 73 443 82 440 110 C438 136 442 163 440 195 C436 204 423 205 413 198 C413 161 410 133 414 103 C418 63 450 44 489 51 C546 60 597 104 624 155 C650 204 647 280 650 342 C640 349 626 344 616 337 Z",
  );
  fill(
    "tap/neck-shadow",
    "M481 51 C543 57 597 103 624 155 C650 204 647 280 650 342 C644 347 638 346 633 344 C632 269 638 205 612 159 C586 111 540 75 481 51 Z",
  );
  shape(
    "tap/spout",
    "M409 184 C418 183 435 185 446 190 L446 204 C436 212 418 209 408 201 Z",
  );
  fill(
    "tap/spout-underside",
    "M408 197 C422 203 437 204 446 199 L446 204 C437 213 418 209 408 201 Z",
  );

  shape(
    "handle/left-base",
    "M527 297 C540 293 562 299 571 308 C576 314 566 319 553 316 C539 314 524 307 525 302 Z",
  );
  shape(
    "handle/left-stem",
    "M540 301 L541 279 L556 282 L556 308 C551 310 544 305 540 301 Z",
  );
  shape(
    "handle/left-lever",
    "M522 271 C535 272 556 278 568 285 C575 290 572 295 565 295 C549 291 533 286 521 281 C516 277 517 272 522 271 Z",
  );
  fill("handle/left-dark", "M540 289 L548 290 L547 305 L540 301 Z");

  shape(
    "handle/right-base",
    "M687 371 C703 366 724 371 734 380 C740 386 732 392 717 389 C704 387 689 382 687 376 Z",
  );
  shape(
    "handle/right-stem",
    "M703 375 L704 350 L718 355 L718 382 C713 383 705 378 703 375 Z",
  );
  shape(
    "handle/right-lever",
    "M685 342 C699 343 722 349 734 357 C740 361 738 367 730 366 C714 363 696 358 683 352 C680 348 681 343 685 342 Z",
  );
  fill("handle/right-dark", "M704 359 L711 362 L711 380 L703 375 Z");

  path(
    "water/knockout",
    "M417 208 L438 210 C441 263 430 317 439 369 C443 401 439 429 444 457 L414 458 C420 413 415 381 419 347 C424 304 417 252 417 208 Z",
    "fill",
    "paper",
  );
  flow("water/left", [
    [419, 212],
    [422, 254],
    [419, 291],
    [423, 329],
    [418, 368],
    [422, 407],
    [417, 451],
  ]);
  flow("water/right", [
    [435, 213],
    [437, 253],
    [433, 296],
    [437, 337],
    [432, 378],
    [436, 418],
    [437, 448],
  ]);
  flow("water/splash", [
    [394, 462],
    [407, 464],
    [407, 450],
    [421, 457],
    [430, 443],
    [439, 456],
    [453, 450],
    [451, 466],
    [466, 469],
  ]);
  flow("water/ripple-near", [
    [383, 472],
    [400, 481],
    [435, 487],
    [470, 484],
    [485, 475],
  ]);
  flow("water/ripple-far", [
    [393, 449],
    [380, 452],
    [377, 458],
  ]);
  shape(
    "water/drop-left",
    "M385 431 C379 427 373 417 378 414 C384 412 390 426 385 431 Z",
  );
  shape(
    "water/drop-right",
    "M459 432 C459 424 467 416 470 420 C473 424 463 435 459 432 Z",
  );
  add("water/dot", ellipse(399, 420, 2.6, 2.6), "fill");

  marks.push(
    ...sinkLettering(
      "EVERY FEATURE",
      [
        [133, 482],
        [523, 722],
        [534, 842],
        [145, 596],
      ],
      "front",
      REAPER_LINE_WIDTH,
    ),
   ...sinkLettering(
      "YOU NEED",
      [
        [581, 718],
        [799, 499],
        [804, 600],
        [589, 820],
      ],
      "right",
      REAPER_LINE_WIDTH,
    ));

  return { width: 900, height: 960, marks };
}
