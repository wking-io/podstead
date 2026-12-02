export type Theme = {
  id: string;
  name: string;
  wordmarkShadow?: string;
  colors: {
    background: string;
    artwork: string;
    face: string;
    highlight: string;
    underside: string;
    shadow: string;
    outline: string;
  };
};

export const themes: Array<Theme> = [
  {
    id: "original",
    name: "Original",
    colors: {
      background: "#FF4ECF",
      artwork: "#A60079",
      face: "#FFF521",
      highlight: "#44D3FF",
      underside: "#02A52E",
      shadow: "#1E1E1E",
      outline: "#1E1E1E",
    },
  },
  {
    id: "cobalt-club",
    name: "Cobalt Club",
    colors: {
      background: "#2342F5",
      artwork: "#15226B",
      face: "#F6F1E3",
      highlight: "#9FC2FF",
      underside: "#FF7C50",
      shadow: "#131D4D",
      outline: "#131D4D",
    },
  },
  {
    id: "festival",
    name: "Festival",
    colors: {
      background: "#FF6B45",
      artwork: "#A22100",
      face: "#FFF3CA",
      highlight: "#5EC4CA",
      underside: "#8C2341",
      shadow: "#35223A",
      outline: "#35223A",
    },
  },
  {
    id: "electric-plum",
    name: "Electric Plum",
    colors: {
      background: "#312061",
      artwork: "#7867CE",
      face: "#C7FF5B",
      highlight: "#A79AFF",
      underside: "#EA6ECC",
      shadow: "#171127",
      outline: "#171127",
    },
  },
  {
    id: "after-hours",
    name: "After Hours",
    colors: {
      background: "#151A33",
      artwork: "#38409C",
      face: "#FF92AD",
      highlight: "#7B8DFA",
      underside: "#7950BD",
      shadow: "#30203F",
      outline: "#30203F",
    },
  },
  {
    id: "jungle-rave",
    name: "Jungle Rave",
    colors: {
      background: "#006847",
      artwork: "#003423",
      face: "#F0FF51",
      highlight: "#6FE4E6",
      underside: "#D44EBF",
      shadow: "#06392F",
      outline: "#092521",
    },
    wordmarkShadow: "#090D1F",
  },
  {
    id: "purple-haze",
    name: "Purple Haze",
    colors: {
      background: "#4F2575",
      artwork: "#1B102C",
      face: "#FFC279",
      highlight: "#D0A4FF",
      underside: "#F04C91",
      shadow: "#29143D",
      outline: "#1B102B",
    },
    wordmarkShadow: "#1B102B",
  },
  {
    id: "azure-cream",
    name: "Azure Cream",
    colors: {
      background: "#215AD2",
      artwork: "#102D69",
      face: "#FFF0BE",
      highlight: "#A8DCE8",
      underside: "#E27B8D",
      shadow: "#1E3566",
      outline: "#172743",
    },
    wordmarkShadow: "#172743",
  },
  {
    id: "violet-fizz",
    name: "Violet Fizz",
    colors: {
      background: "#6B36D8",
      artwork: "#341671",
      face: "#FFDD79",
      highlight: "#5FE3C1",
      underside: "#FF6688",
      shadow: "#B23177",
      outline: "#B23177",
    },
  },
  {
    id: "cream-heat",
    name: "Cream Heat",
    colors: {
      background: "#F05B24",
      artwork: "#812909",
      face: "#FFF6D3",
      highlight: "#47C9F5",
      underside: "#144CCB",
      shadow: "#25213C",
      outline: "#1E1B29",
    },
    wordmarkShadow: "#241B42",
  },
  {
    id: "turquoise-fizz",
    name: "Turquoise Fizz",
    colors: {
      background: "#E7A81F",
      artwork: "#76550D",
      face: "#FFF3C5",
      highlight: "#38D9BC",
      underside: "#F35C7E",
      shadow: "#6B36D8",
      outline: "#6B36D8",
    },
  },
];
