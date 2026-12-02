package service

import (
	"errors"

	"dio_wapp/server/internal/model"
	"dio_wapp/server/internal/xerr"

	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

func activeAdminMembershipTx(tx *gorm.DB, userID uint64, agencyID uint64) (bool, error) {
	var agency model.Agency
	if err := tx.Clauses(clause.Locking{Strength: "SHARE"}).Select("id", "status").First(&agency, agencyID).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return false, nil
		}
		return false, err
	}
	if agency.Status != model.MemberStatusNormal {
		return false, nil
	}
	var admin model.AdminMember
	err := tx.Clauses(clause.Locking{Strength: "SHARE"}).
		Where("user_id = ? AND agency_id = ?", userID, agencyID).First(&admin).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	return admin.Status == model.MemberStatusNormal, nil
}

func activeAdminAgencyTx(tx *gorm.DB, userID uint64, agencyID uint64) (bool, error) {
	var user model.User
	if err := tx.Clauses(clause.Locking{Strength: "SHARE"}).Select("id", "status").First(&user, userID).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return false, nil
		}
		return false, err
	}
	if user.Status != model.UserStatusNormal {
		return false, nil
	}
	return activeAdminMembershipTx(tx, userID, agencyID)
}

// lockAdminAndTargetUserTx acquires user row locks in deterministic ID order and
// avoids upgrading a SHARE lock to UPDATE on the same user row during self-adjustments.
func lockAdminAndTargetUserTx(tx *gorm.DB, operatorID uint64, agencyID uint64, targetUserID uint64) (model.User, error) {
	var operator model.User
	var target model.User
	var targetMissing bool

	switch {
	case operatorID == targetUserID:
		if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).First(&target, targetUserID).Error; err != nil {
			if errors.Is(err, gorm.ErrRecordNotFound) {
				return model.User{}, xerr.New(403, "admin_forbidden", "admin no longer has permission for this agency")
			}
			return model.User{}, err
		}
		operator = target
	case operatorID < targetUserID:
		if err := tx.Clauses(clause.Locking{Strength: "SHARE"}).Select("id", "status").First(&operator, operatorID).Error; err != nil {
			if errors.Is(err, gorm.ErrRecordNotFound) {
				return model.User{}, xerr.New(403, "admin_forbidden", "admin no longer has permission for this agency")
			}
			return model.User{}, err
		}
		if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).First(&target, targetUserID).Error; err != nil {
			if errors.Is(err, gorm.ErrRecordNotFound) {
				targetMissing = true
			} else {
				return model.User{}, err
			}
		}
	default:
		if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).First(&target, targetUserID).Error; err != nil {
			if errors.Is(err, gorm.ErrRecordNotFound) {
				targetMissing = true
			} else {
				return model.User{}, err
			}
		}
		if err := tx.Clauses(clause.Locking{Strength: "SHARE"}).Select("id", "status").First(&operator, operatorID).Error; err != nil {
			if errors.Is(err, gorm.ErrRecordNotFound) {
				return model.User{}, xerr.New(403, "admin_forbidden", "admin no longer has permission for this agency")
			}
			return model.User{}, err
		}
	}

	if operator.Status != model.UserStatusNormal {
		return model.User{}, xerr.New(403, "admin_forbidden", "admin no longer has permission for this agency")
	}
	isAdmin, err := activeAdminMembershipTx(tx, operatorID, agencyID)
	if err != nil {
		return model.User{}, err
	}
	if !isAdmin {
		return model.User{}, xerr.New(403, "admin_forbidden", "admin no longer has permission for this agency")
	}
	if targetMissing {
		return model.User{}, xerr.New(404, "user_not_found", "user not found")
	}
	return target, nil
}

func activeReviewerRoleTx(tx *gorm.DB, userID uint64, agencyID uint64, groupID uint64) (bool, bool, error) {
	var user model.User
	if err := tx.Clauses(clause.Locking{Strength: "SHARE"}).Select("id", "status").First(&user, userID).Error; err != nil {
		return false, false, err
	}
	if user.Status != model.UserStatusNormal {
		return false, false, nil
	}

	var agency model.Agency
	if err := tx.Clauses(clause.Locking{Strength: "SHARE"}).Select("id", "status").First(&agency, agencyID).Error; err != nil {
		return false, false, err
	}
	if agency.Status != model.MemberStatusNormal {
		return false, false, nil
	}
	var group model.IdolGroup
	if err := tx.Clauses(clause.Locking{Strength: "SHARE"}).Select("id", "agency_id", "status").First(&group, groupID).Error; err != nil {
		return false, false, err
	}
	if group.AgencyID != agencyID || group.Status != model.MemberStatusNormal {
		return false, false, nil
	}

	var admin model.AdminMember
	err := tx.Clauses(clause.Locking{Strength: "SHARE"}).
		Where("user_id = ? AND agency_id = ?", userID, agencyID).First(&admin).Error
	if err != nil && !errors.Is(err, gorm.ErrRecordNotFound) {
		return false, false, err
	}
	isAdmin := err == nil && admin.Status == model.MemberStatusNormal

	var member model.StaffMember
	err = tx.Clauses(clause.Locking{Strength: "SHARE"}).
		Where("user_id = ? AND agency_id = ? AND group_id = ?", userID, agencyID, groupID).First(&member).Error
	if err != nil && !errors.Is(err, gorm.ErrRecordNotFound) {
		return false, false, err
	}
	isLeader := err == nil && member.Status == model.MemberStatusNormal && member.Role == model.StaffRoleTeamLeader
	return isAdmin, isLeader, nil
}
