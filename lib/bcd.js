'use strict'
// Reading `bcdedit /enum`. Element names are the same in every Windows language; yes/no values are translated, so "on" means
// the element is there and its value is not a word for no. .NET regular expressions for PowerShell -match.
const NO = 'No|Ei|Nein|Nej|Nei|Nee|Non|Não|Nie|Нет'
const on = name => `(?m)^${name}\\s+(?!(${NO})\\s*$)\\S`
const is = (name, value) => `(?m)^${name}\\s+${value}\\s*$`

module.exports = { on, is, NO }
