// 由 tools/extract-levels.mjs 从 Klotski-3D.html 自动生成，请勿手改。
import type { BlockDef, Level, Move, Vec3 } from "./types";

export const PALETTE = {
  core: 16011566,
  sage: 3129488,
  slate: 4038639,
  ochre: 16104238,
  clay: 10190576
} as const;

export const CLASSIC_LEVELS = [
  {
    id: "c_01",
    num: "01",
    tutorialType: "c01",
    precomputedPar: 4,
    grid: [3, 2, 3],
    exit: {
      pos: [1, 0, 2],
      size: [2, 2, 1],
      dir: [0, 0, 1]
    },
    blocks: [
      {
        id: "core",
        isCore: true,
        size: [2, 2, 1],
        pos: [0, 0, 0],
        color: 16011566
      },
      {
        id: "t1",
        isCore: false,
        size: [1, 2, 1],
        pos: [2, 0, 1],
        color: 3129488
      },
      {
        id: "t2",
        isCore: false,
        size: [1, 1, 1],
        pos: [0, 0, 1],
        color: 4038639
      },
      {
        id: "t3",
        isCore: false,
        size: [1, 1, 1],
        pos: [0, 1, 1],
        color: 16104238
      }
    ]
  },
  {
    id: "c_02",
    num: "02",
    precomputedPar: 10,
    grid: [3, 3, 3],
    exit: {
      pos: [1, 0, 2],
      size: [2, 2, 1],
      dir: [0, 0, 1]
    },
    blocks: [
      {
        id: "core",
        isCore: true,
        size: [2, 2, 1],
        pos: [0, 0, 0],
        color: 16011566
      },
      {
        id: "b1",
        isCore: false,
        size: [1, 2, 1],
        pos: [2, 0, 0],
        color: 3129488
      },
      {
        id: "b2",
        isCore: false,
        size: [2, 1, 1],
        pos: [0, 2, 0],
        color: 4038639
      },
      {
        id: "b3",
        isCore: false,
        size: [1, 1, 2],
        pos: [0, 0, 1],
        color: 4038639
      },
      {
        id: "b4",
        isCore: false,
        size: [1, 1, 2],
        pos: [1, 1, 1],
        color: 16104238
      },
      {
        id: "b5",
        isCore: false,
        size: [1, 2, 1],
        pos: [2, 0, 1],
        color: 3129488
      },
      {
        id: "b6",
        isCore: false,
        size: [2, 1, 1],
        pos: [1, 2, 2],
        color: 4038639
      },
      {
        id: "b7",
        isCore: false,
        size: [1, 1, 1],
        pos: [2, 0, 2],
        color: 10190576
      }
    ]
  },
  {
    id: "c_03",
    num: "03",
    precomputedPar: 10,
    grid: [3, 3, 4],
    exit: {
      pos: [1, 0, 3],
      size: [2, 2, 1],
      dir: [0, 0, 1]
    },
    blocks: [
      {
        id: "core",
        isCore: true,
        size: [2, 2, 1],
        pos: [1, 0, 1],
        color: 16011566
      },
      {
        id: "b1",
        isCore: false,
        size: [2, 1, 2],
        pos: [0, 0, 2],
        color: 16104238
      },
      {
        id: "b2",
        isCore: false,
        size: [1, 1, 2],
        pos: [2, 0, 2],
        color: 4038639
      },
      {
        id: "b3",
        isCore: false,
        size: [2, 1, 2],
        pos: [1, 2, 0],
        color: 16104238
      },
      {
        id: "b4",
        isCore: false,
        size: [1, 2, 1],
        pos: [2, 1, 2],
        color: 3129488
      },
      {
        id: "b5",
        isCore: false,
        size: [1, 2, 1],
        pos: [2, 1, 3],
        color: 3129488
      },
      {
        id: "b6",
        isCore: false,
        size: [1, 2, 1],
        pos: [1, 0, 0],
        color: 3129488
      },
      {
        id: "b7",
        isCore: false,
        size: [1, 2, 1],
        pos: [1, 1, 3],
        color: 3129488
      }
    ]
  },
  {
    id: "c_04",
    num: "04",
    precomputedPar: 8,
    grid: [3, 4, 3],
    exit: {
      pos: [1, 0, 2],
      size: [2, 2, 1],
      dir: [0, 0, 1]
    },
    blocks: [
      {
        id: "core",
        isCore: true,
        size: [2, 2, 1],
        pos: [0, 2, 0],
        color: 16011566
      },
      {
        id: "b1",
        isCore: false,
        size: [1, 2, 1],
        pos: [2, 2, 0],
        color: 3129488
      },
      {
        id: "b2",
        isCore: false,
        size: [2, 1, 1],
        pos: [0, 0, 0],
        color: 16104238
      },
      {
        id: "b3",
        isCore: false,
        size: [1, 2, 1],
        pos: [2, 0, 0],
        color: 3129488
      },
      {
        id: "b4",
        isCore: false,
        size: [1, 1, 2],
        pos: [0, 2, 1],
        color: 4038639
      },
      {
        id: "b5",
        isCore: false,
        size: [1, 2, 1],
        pos: [1, 0, 1],
        color: 3129488
      },
      {
        id: "b6",
        isCore: false,
        size: [2, 1, 1],
        pos: [1, 2, 2],
        color: 4038639
      },
      {
        id: "b7",
        isCore: false,
        size: [1, 1, 1],
        pos: [2, 0, 2],
        color: 10190576
      }
    ]
  },
  {
    id: "c_05",
    num: "05",
    precomputedPar: 10,
    grid: [4, 3, 3],
    exit: {
      pos: [2, 0, 1],
      size: [2, 2, 2],
      dir: [0, 0, 1]
    },
    blocks: [
      {
        id: "core",
        isCore: true,
        size: [2, 2, 2],
        pos: [0, 0, 0],
        color: 16011566
      },
      {
        id: "b1",
        isCore: false,
        size: [2, 1, 2],
        pos: [0, 2, 0],
        color: 16104238
      },
      {
        id: "b2",
        isCore: false,
        size: [1, 2, 1],
        pos: [2, 0, 0],
        color: 3129488
      },
      {
        id: "b3",
        isCore: false,
        size: [1, 1, 2],
        pos: [3, 0, 0],
        color: 4038639
      },
      {
        id: "b4",
        isCore: false,
        size: [1, 2, 1],
        pos: [3, 1, 1],
        color: 3129488
      },
      {
        id: "b5",
        isCore: false,
        size: [2, 1, 1],
        pos: [0, 0, 2],
        color: 4038639
      },
      {
        id: "b6",
        isCore: false,
        size: [1, 2, 1],
        pos: [2, 0, 2],
        color: 3129488
      },
      {
        id: "b7",
        isCore: false,
        size: [1, 1, 1],
        pos: [3, 0, 2],
        color: 10190576
      },
      {
        id: "b8",
        isCore: false,
        size: [2, 1, 1],
        pos: [1, 2, 2],
        color: 4038639
      }
    ]
  },
  {
    id: "c_06",
    num: "06",
    precomputedPar: 7,
    grid: [4, 3, 3],
    exit: {
      pos: [2, 1, 1],
      size: [2, 2, 2],
      dir: [0, 0, 1]
    },
    blocks: [
      {
        id: "core",
        isCore: true,
        size: [2, 2, 2],
        pos: [0, 0, 0],
        color: 16011566
      },
      {
        id: "b1",
        isCore: false,
        size: [2, 1, 1],
        pos: [0, 2, 0],
        color: 4038639
      },
      {
        id: "b2",
        isCore: false,
        size: [1, 2, 1],
        pos: [2, 0, 0],
        color: 3129488
      },
      {
        id: "b3",
        isCore: false,
        size: [2, 1, 2],
        pos: [2, 0, 1],
        color: 16104238
      },
      {
        id: "b4",
        isCore: false,
        size: [1, 2, 1],
        pos: [3, 1, 1],
        color: 3129488
      },
      {
        id: "b5",
        isCore: false,
        size: [2, 1, 1],
        pos: [0, 0, 2],
        color: 4038639
      },
      {
        id: "b6",
        isCore: false,
        size: [1, 1, 1],
        pos: [2, 2, 2],
        color: 10190576
      }
    ]
  },
  {
    id: "c_07",
    num: "07",
    precomputedPar: 13,
    grid: [4, 3, 4],
    exit: {
      pos: [1, 0, 2],
      size: [2, 2, 2],
      dir: [0, 0, 1]
    },
    blocks: [
      {
        id: "core",
        isCore: true,
        size: [2, 2, 2],
        pos: [2, 1, 1],
        color: 16011566
      },
      {
        id: "b1",
        isCore: false,
        size: [2, 1, 2],
        pos: [0, 2, 0],
        color: 16104238
      },
      {
        id: "b2",
        isCore: false,
        size: [2, 1, 2],
        pos: [1, 0, 0],
        color: 16104238
      },
      {
        id: "b3",
        isCore: false,
        size: [2, 1, 2],
        pos: [0, 2, 2],
        color: 16104238
      },
      {
        id: "b4",
        isCore: false,
        size: [1, 2, 1],
        pos: [0, 0, 2],
        color: 3129488
      },
      {
        id: "b5",
        isCore: false,
        size: [1, 1, 2],
        pos: [1, 1, 0],
        color: 4038639
      },
      {
        id: "b6",
        isCore: false,
        size: [2, 1, 1],
        pos: [2, 2, 0],
        color: 4038639
      },
      {
        id: "b7",
        isCore: false,
        size: [1, 2, 1],
        pos: [1, 0, 3],
        color: 3129488
      },
      {
        id: "b8",
        isCore: false,
        size: [2, 1, 2],
        pos: [2, 0, 2],
        color: 16104238
      },
      {
        id: "b9",
        isCore: false,
        size: [1, 2, 1],
        pos: [0, 0, 3],
        color: 3129488
      },
      {
        id: "b10",
        isCore: false,
        size: [1, 2, 1],
        pos: [3, 1, 3],
        color: 3129488
      }
    ]
  }
] as unknown as Level[];

export const GRAVITY_LEVELS = [
  {
    id: "g_01",
    num: "01",
    tutorialType: "g01",
    precomputedPar: 4,
    grid: [3, 3, 3],
    exit: {
      pos: [1, 0, 2],
      size: [2, 2, 1],
      dir: [0, 0, 1]
    },
    blocks: [
      {
        id: "core",
        isCore: true,
        size: [2, 2, 1],
        pos: [0, 1, 1],
        color: 16011566
      },
      {
        id: "g1",
        isCore: false,
        size: [1, 1, 1],
        pos: [0, 0, 1],
        color: 16104238
      },
      {
        id: "g2",
        isCore: false,
        size: [1, 2, 1],
        pos: [2, 0, 1],
        color: 3129488
      },
      {
        id: "g3",
        isCore: false,
        size: [1, 2, 1],
        pos: [1, 0, 2],
        color: 4038639
      }
    ]
  },
  {
    id: "g_02",
    num: "02",
    precomputedPar: 5,
    grid: [3, 3, 4],
    exit: {
      pos: [1, 0, 3],
      size: [2, 2, 1],
      dir: [0, 0, 1]
    },
    blocks: [
      {
        id: "core",
        isCore: true,
        size: [2, 2, 1],
        pos: [0, 1, 0],
        color: 16011566
      },
      {
        id: "b1",
        isCore: false,
        size: [1, 1, 2],
        pos: [0, 0, 0],
        color: 4038639
      },
      {
        id: "b2",
        isCore: false,
        size: [1, 1, 2],
        pos: [1, 0, 0],
        color: 4038639
      },
      {
        id: "b3",
        isCore: false,
        size: [1, 2, 1],
        pos: [2, 0, 0],
        color: 3129488
      },
      {
        id: "b4",
        isCore: false,
        size: [2, 1, 1],
        pos: [0, 0, 2],
        color: 16104238
      },
      {
        id: "b5",
        isCore: false,
        size: [1, 1, 1],
        pos: [1, 1, 2],
        color: 10190576
      }
    ]
  },
  {
    id: "g_03",
    num: "03",
    precomputedPar: 5,
    grid: [4, 3, 3],
    exit: {
      pos: [2, 0, 2],
      size: [2, 2, 1],
      dir: [0, 0, 1]
    },
    blocks: [
      {
        id: "core",
        isCore: true,
        size: [2, 2, 1],
        pos: [0, 1, 0],
        color: 16011566
      },
      {
        id: "b1",
        isCore: false,
        size: [2, 1, 1],
        pos: [0, 0, 0],
        color: 4038639
      },
      {
        id: "b2",
        isCore: false,
        size: [1, 2, 1],
        pos: [2, 0, 0],
        color: 3129488
      },
      {
        id: "b3",
        isCore: false,
        size: [2, 1, 1],
        pos: [0, 0, 1],
        color: 16104238
      },
      {
        id: "b4",
        isCore: false,
        size: [1, 1, 1],
        pos: [1, 1, 1],
        color: 10190576
      },
      {
        id: "b5",
        isCore: false,
        size: [1, 2, 1],
        pos: [2, 0, 1],
        color: 3129488
      }
    ]
  },
  {
    id: "g_04",
    num: "04",
    precomputedPar: 4,
    grid: [4, 4, 3],
    exit: {
      pos: [2, 0, 2],
      size: [2, 2, 1],
      dir: [0, 0, 1]
    },
    blocks: [
      {
        id: "core",
        isCore: true,
        size: [2, 2, 1],
        pos: [0, 2, 0],
        color: 16011566
      },
      {
        id: "b1",
        isCore: false,
        size: [2, 1, 1],
        pos: [0, 1, 0],
        color: 16104238
      },
      {
        id: "b2",
        isCore: false,
        size: [2, 1, 1],
        pos: [0, 0, 0],
        color: 4038639
      },
      {
        id: "b3",
        isCore: false,
        size: [1, 2, 1],
        pos: [2, 0, 0],
        color: 3129488
      },
      {
        id: "b4",
        isCore: false,
        size: [1, 1, 2],
        pos: [3, 0, 0],
        color: 4038639
      }
    ]
  },
  {
    id: "g_05",
    num: "05",
    precomputedPar: 6,
    grid: [4, 3, 4],
    exit: {
      pos: [2, 0, 3],
      size: [2, 2, 1],
      dir: [0, 0, 1]
    },
    blocks: [
      {
        id: "core",
        isCore: true,
        size: [2, 2, 1],
        pos: [0, 1, 0],
        color: 16011566
      },
      {
        id: "b1",
        isCore: false,
        size: [1, 1, 2],
        pos: [0, 0, 0],
        color: 4038639
      },
      {
        id: "b2",
        isCore: false,
        size: [1, 1, 2],
        pos: [1, 0, 0],
        color: 4038639
      },
      {
        id: "b3",
        isCore: false,
        size: [1, 2, 1],
        pos: [2, 0, 0],
        color: 3129488
      },
      {
        id: "b4",
        isCore: false,
        size: [1, 1, 2],
        pos: [3, 0, 0],
        color: 16104238
      },
      {
        id: "b5",
        isCore: false,
        size: [2, 1, 1],
        pos: [0, 0, 2],
        color: 4038639
      },
      {
        id: "b6",
        isCore: false,
        size: [1, 1, 1],
        pos: [0, 1, 2],
        color: 10190576
      },
      {
        id: "b7",
        isCore: false,
        size: [1, 2, 1],
        pos: [2, 0, 1],
        color: 3129488
      }
    ]
  }
] as unknown as Level[];

export const C01_PATH = [
  {
    blockId: "t1",
    from: [2, 0, 1],
    dir: [0, 0, 1],
    steps: 1
  },
  {
    blockId: "t1",
    from: [2, 0, 2],
    dir: [-1, 0, 0],
    steps: 2
  },
  {
    blockId: "core",
    from: [0, 0, 0],
    dir: [1, 0, 0],
    steps: 1
  },
  {
    blockId: "core",
    from: [1, 0, 0],
    dir: [0, 0, 1],
    steps: 2
  }
] as unknown as Array<{ blockId: string; from: Vec3; dir: Vec3; steps: number }>;

export const G01_PATH = [
  {
    blockId: "g2",
    from: [2, 0, 1],
    dir: [0, 0, -1],
    steps: 1
  },
  {
    blockId: "core",
    from: [0, 1, 1],
    dir: [1, 0, 0],
    steps: 1
  },
  {
    blockId: "g3",
    from: [1, 0, 2],
    dir: [-1, 0, 0],
    steps: 1
  },
  {
    blockId: "core",
    from: [1, 0, 1],
    dir: [0, 0, 1],
    steps: 1
  }
] as unknown as Array<{ blockId: string; from: Vec3; dir: Vec3; steps: number }>;

export type TutorialPath = Array<{ blockId: string; from: Vec3; dir: Vec3; steps: number }>;

export type { BlockDef, Level, Move };
