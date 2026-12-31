'use strict'
const {features,score}=require('./matins-features')

function classify(text, model = require('./matins-weights.json'), previous){
  const tokens=model.labels.includes('peer')
    ? require('./matins-reference').referenceFeatures(text,model.lexicalWeight)
    : features(text,previous,model.lexicalWeight)
  return score(tokens,model)
}

module.exports={classify}
