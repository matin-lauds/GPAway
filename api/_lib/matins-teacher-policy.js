'use strict'

// "Don't change teachers" is a constraint on the previous section. Strip
// only the teacher phrase so it cannot negate the day or a section change.
const faculty='(?:(?:任|授)[课課])?(?:老[师師]|教[师師]|教授)'
const original='(?:原[来來本有]?|[现現]在|之前|同一[位个個]?|原先)(?:的)?'
const instructor='(?:instructors?|teachers?|prof(?:essor)?s?|lecturers?|faculty)\\b'
const keepTeacher=[
  '(?:不要|[别別]|不用|不能|不想|不|勿)(?:再)?(?:更[换換改]|[换換动動改])(?:掉)?(?:'+original+')?'+faculty,
  faculty+'(?:[请請]|也|就|先|要)?(?:保持不|不要|[别別]|不用|不能|不)(?:更[换換改]|[换換动動改变變])',
  '(?:保持|保留|沿用)(?:'+original+')?'+faculty+'(?:不[变變])?|(?:[还還]是|就要|只要)'+original+faculty,
  '\\b(?:(?:keep|retain|stick with|stay with) (?:my |the |our )?(?:(?:same|current|original|previous) )?|same )'+instructor+'(?: unchanged| the same| as before)?',
  '\\b(?:(?:don[’\']t|do not|never) (?:change|switch|replace)|without (?:changing|switching|replacing)) (?:my |the |our )?'+instructor,
  '\\b'+instructor+' (?:must |should |has to )?(?:stay|remain|be) (?:the same|unchanged)\\b',
  '\\bleave (?:my |the |our )?'+instructor+' unchanged\\b'
].join('|')
const releaseTeacher=[
  '(?:不用|不要|[无無]需|不必|不需要|不一定要)(?:(?:保持|保留|沿用)(?:'+original+')?|(?:用|是)?'+original+')'+faculty,
  faculty+'(?:也|都|[现現]在)?(?:可以|能)[换換改]|[换換]'+faculty+'也(?:可以|行)',
  '\\b(?:no need to|don[’\']t (?:need|have) to|do not (?:need|have) to|don[’\']t|do not) (?:keep|retain|stick with) (?:my |the )?(?:(?:same|current|original|previous) )?'+instructor,
  '\\b(?:a different |another )'+instructor+' (?:is|would be) (?:okay|ok|fine)\\b'
].join('|')
const teacherPolicyPattern=new RegExp('('+releaseTeacher+')|'+keepTeacher,'gi')
function teacherPolicy(q,edit){
  return String(q||'').replace(teacherPolicyPattern,(_,release)=>{
    edit?.('sameInstructor',true,!!release)
    return ' '
  })
}
module.exports={teacherPolicy}
