# Handwriting → text: 60 cases

- Words right (ignoring punctuation and case): **57/60 (95.0%)**
- Exactly right (case and spaces): 56/60 (93.3%)
- Character error rate: 2.12%
- Average time per conversion: 763 ms
- Typed text height ÷ handwriting height: median 0.92, range 0.44–1.10 (1.00 = same size)
- Ink always replaced by text when read: yes

## By pen style
| style | cases | right | char errors |
|---|---|---|---|
| cursive | 5 | 80.0% | 5.5% |
| hershey_script_1 | 5 | 100.0% | 0.0% |
| scripts | 5 | 80.0% | 6.7% |
| ems_felix | 5 | 100.0% | 0.0% |
| scriptc | 5 | 80.0% | 13.3% |
| ems_allure | 5 | 100.0% | 0.0% |
| futural | 5 | 100.0% | 0.0% |
| ems_readability | 5 | 100.0% | 0.0% |
| futuram | 4 | 100.0% | 0.0% |
| ems_nixish | 4 | 100.0% | 0.0% |
| timesr | 4 | 100.0% | 0.0% |
| hershey_sans_1 | 4 | 100.0% | 0.0% |
| timesi | 4 | 100.0% | 0.0% |

## By writing size (board units)
| size | cases | right | char errors |
|---|---|---|---|
| 18 | 9 | 100.0% | 0.0% |
| 26 | 8 | 87.5% | 3.4% |
| 36 | 10 | 100.0% | 0.0% |
| 50 | 10 | 100.0% | 0.0% |
| 70 | 8 | 100.0% | 0.0% |
| 100 | 6 | 83.3% | 5.6% |
| 140 | 9 | 88.9% | 7.4% |

## By slant
| slant | cases | right | char errors |
|---|---|---|---|
| upright | 18 | 100.0% | 0.0% |
| some slant | 21 | 90.5% | 2.9% |
| strong slant | 21 | 95.2% | 3.2% |

## By hand shake
| shake | cases | right | char errors |
|---|---|---|---|
| some shake | 21 | 95.2% | 1.6% |
| steady | 20 | 100.0% | 0.0% |
| shaky | 19 | 89.5% | 4.9% |

## Lines
| lines | cases | right | char errors |
|---|---|---|---|
| 1 | 54 | 94.4% | 2.4% |
| 2 | 6 | 100.0% | 0.0% |

## Misses (3)
| # | expected | read | style | size | slant | shake |
|---|---|---|---|---|---|---|
| 28 | x + y = z | x+y = 8 | scripts | 100 | 0.1 | 0.017 |
| 30 | Q K V | 2KU | scriptc | 140 | 0.28 | 0.027 |
| 52 | transformer | trams.jormar | cursive | 26 | -0.17 | 0.028 |
