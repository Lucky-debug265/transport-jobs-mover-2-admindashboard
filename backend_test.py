#!/usr/bin/env python3
"""
Backend API Testing Script for Admin Users Endpoints
Tests the admin users endpoint with filtering capabilities as requested.
"""

import requests
import json
import sys
from typing import Dict, Any, Optional

# Configuration
BASE_URL = "https://relocation-hub-48.preview.emergentagent.com/api"
ADMIN_CREDENTIALS = {
    "email": "moverinfo1@gmail.com",
    "password": "QA96LYnQizfV@NY"
}

class APITester:
    def __init__(self):
        self.admin_token = None
        self.session = requests.Session()
        self.session.headers.update({
            'Content-Type': 'application/json',
            'Accept': 'application/json'
        })
    
    def log_test(self, test_name: str, status: str, details: str = ""):
        """Log test results with consistent formatting"""
        status_symbol = "✅" if status == "PASS" else "❌" if status == "FAIL" else "⚠️"
        print(f"{status_symbol} {test_name}: {status}")
        if details:
            print(f"   Details: {details}")
        print()
    
    def admin_login(self) -> bool:
        """Test admin login and get token"""
        print("🔐 Testing Admin Login...")
        try:
            response = self.session.post(
                f"{BASE_URL}/auth/admin/login",
                json=ADMIN_CREDENTIALS,
                timeout=10
            )
            
            if response.status_code == 200:
                data = response.json()
                if 'token' in data:
                    self.admin_token = data['token']
                    self.session.headers.update({
                        'Authorization': f'Bearer {self.admin_token}'
                    })
                    admin_info = data.get('admin', {})
                    self.log_test(
                        "Admin Login", 
                        "PASS", 
                        f"Token received, Admin: {admin_info.get('email', 'N/A')}"
                    )
                    return True
                else:
                    self.log_test("Admin Login", "FAIL", "No token in response")
                    return False
            else:
                self.log_test(
                    "Admin Login", 
                    "FAIL", 
                    f"Status: {response.status_code}, Response: {response.text[:200]}"
                )
                return False
                
        except Exception as e:
            self.log_test("Admin Login", "FAIL", f"Exception: {str(e)}")
            return False
    
    def test_admin_users_all(self) -> bool:
        """Test GET /api/admin/users - returns all users"""
        print("👥 Testing Admin Users - All Users...")
        try:
            response = self.session.get(f"{BASE_URL}/admin/users", timeout=10)
            
            if response.status_code == 200:
                users = response.json()
                if isinstance(users, list):
                    # Check if users have required fields
                    required_fields = ['full_name', 'surname', 'email', 'phone', 'country', 'province', 'physical_address', 'currency', 'currency_symbol']
                    
                    if users:
                        sample_user = users[0]
                        # Check for required fields, but allow phone to be None/missing since it's optional in registration
                        core_fields = ['full_name', 'surname', 'email', 'country', 'province', 'physical_address', 'currency', 'currency_symbol']
                        missing_fields = [field for field in core_fields if field not in sample_user]
                        
                        if missing_fields:
                            self.log_test(
                                "Admin Users - All", 
                                "FAIL", 
                                f"Missing core fields in user object: {missing_fields}"
                            )
                            return False
                        else:
                            # Check if phone field exists (can be None)
                            phone_status = "present" if 'phone' in sample_user else "missing"
                            phone_value = sample_user.get('phone', 'N/A')
                            self.log_test(
                                "Admin Users - All", 
                                "PASS", 
                                f"Retrieved {len(users)} users with core fields. Phone field: {phone_status} (value: {phone_value})"
                            )
                            return True
                    else:
                        self.log_test(
                            "Admin Users - All", 
                            "PASS", 
                            "No users found (empty list returned)"
                        )
                        return True
                else:
                    self.log_test("Admin Users - All", "FAIL", "Response is not a list")
                    return False
            else:
                self.log_test(
                    "Admin Users - All", 
                    "FAIL", 
                    f"Status: {response.status_code}, Response: {response.text[:200]}"
                )
                return False
                
        except Exception as e:
            self.log_test("Admin Users - All", "FAIL", f"Exception: {str(e)}")
            return False
    
    def test_admin_users_country_filter(self) -> bool:
        """Test GET /api/admin/users?country=South%20Africa - country filtering"""
        print("🌍 Testing Admin Users - Country Filter...")
        try:
            response = self.session.get(
                f"{BASE_URL}/admin/users?country=South%20Africa", 
                timeout=10
            )
            
            if response.status_code == 200:
                users = response.json()
                if isinstance(users, list):
                    # Check if all returned users are from South Africa
                    non_sa_users = [u for u in users if u.get('country') != 'South Africa']
                    
                    if non_sa_users:
                        self.log_test(
                            "Admin Users - Country Filter", 
                            "FAIL", 
                            f"Found {len(non_sa_users)} users not from South Africa"
                        )
                        return False
                    else:
                        self.log_test(
                            "Admin Users - Country Filter", 
                            "PASS", 
                            f"Retrieved {len(users)} South African users only"
                        )
                        return True
                else:
                    self.log_test("Admin Users - Country Filter", "FAIL", "Response is not a list")
                    return False
            else:
                self.log_test(
                    "Admin Users - Country Filter", 
                    "FAIL", 
                    f"Status: {response.status_code}, Response: {response.text[:200]}"
                )
                return False
                
        except Exception as e:
            self.log_test("Admin Users - Country Filter", "FAIL", f"Exception: {str(e)}")
            return False
    
    def test_admin_users_search(self) -> bool:
        """Test GET /api/admin/users?search=sarah - search functionality"""
        print("🔍 Testing Admin Users - Search Filter...")
        try:
            response = self.session.get(
                f"{BASE_URL}/admin/users?search=sarah", 
                timeout=10
            )
            
            if response.status_code == 200:
                users = response.json()
                if isinstance(users, list):
                    # Check if all returned users contain "sarah" in name or email
                    search_term = "sarah"
                    non_matching_users = []
                    
                    for user in users:
                        full_name = user.get('full_name', '').lower()
                        surname = user.get('surname', '').lower()
                        email = user.get('email', '').lower()
                        phone = user.get('phone', '').lower()
                        
                        if not (search_term in full_name or 
                               search_term in surname or 
                               search_term in email or 
                               search_term in phone):
                            non_matching_users.append(user)
                    
                    if non_matching_users:
                        self.log_test(
                            "Admin Users - Search Filter", 
                            "FAIL", 
                            f"Found {len(non_matching_users)} users not matching 'sarah'"
                        )
                        return False
                    else:
                        self.log_test(
                            "Admin Users - Search Filter", 
                            "PASS", 
                            f"Retrieved {len(users)} users matching 'sarah'"
                        )
                        return True
                else:
                    self.log_test("Admin Users - Search Filter", "FAIL", "Response is not a list")
                    return False
            else:
                self.log_test(
                    "Admin Users - Search Filter", 
                    "FAIL", 
                    f"Status: {response.status_code}, Response: {response.text[:200]}"
                )
                return False
                
        except Exception as e:
            self.log_test("Admin Users - Search Filter", "FAIL", f"Exception: {str(e)}")
            return False
    
    def test_countries_endpoint(self) -> bool:
        """Test GET /api/countries - returns countries list"""
        print("🗺️ Testing Countries Endpoint...")
        try:
            response = self.session.get(f"{BASE_URL}/countries", timeout=10)
            
            if response.status_code == 200:
                data = response.json()
                if isinstance(data, dict) and 'countries' in data and 'data' in data:
                    countries_list = data['countries']
                    countries_data = data['data']
                    
                    if isinstance(countries_list, list) and len(countries_list) > 0:
                        # Check if South Africa is in the list
                        if 'South Africa' in countries_list:
                            self.log_test(
                                "Countries Endpoint", 
                                "PASS", 
                                f"Retrieved {len(countries_list)} countries including South Africa"
                            )
                            return True
                        else:
                            self.log_test(
                                "Countries Endpoint", 
                                "FAIL", 
                                "South Africa not found in countries list"
                            )
                            return False
                    else:
                        self.log_test("Countries Endpoint", "FAIL", "Countries list is empty or invalid")
                        return False
                else:
                    self.log_test("Countries Endpoint", "FAIL", "Invalid response structure")
                    return False
            else:
                self.log_test(
                    "Countries Endpoint", 
                    "FAIL", 
                    f"Status: {response.status_code}, Response: {response.text[:200]}"
                )
                return False
                
        except Exception as e:
            self.log_test("Countries Endpoint", "FAIL", f"Exception: {str(e)}")
            return False
    
    def run_all_tests(self):
        """Run all admin users endpoint tests"""
        print("=" * 60)
        print("🚀 ADMIN USERS ENDPOINT TESTING")
        print("=" * 60)
        print()
        
        # Test results tracking
        results = {}
        
        # 1. Admin Login
        results['admin_login'] = self.admin_login()
        if not results['admin_login']:
            print("❌ Cannot proceed without admin authentication")
            return results
        
        # 2. Test all admin users endpoints
        results['admin_users_all'] = self.test_admin_users_all()
        results['admin_users_country'] = self.test_admin_users_country_filter()
        results['admin_users_search'] = self.test_admin_users_search()
        results['countries_endpoint'] = self.test_countries_endpoint()
        
        # Summary
        print("=" * 60)
        print("📊 TEST SUMMARY")
        print("=" * 60)
        
        passed = sum(1 for result in results.values() if result)
        total = len(results)
        
        for test_name, result in results.items():
            status = "✅ PASS" if result else "❌ FAIL"
            print(f"{status} {test_name.replace('_', ' ').title()}")
        
        print()
        print(f"Overall: {passed}/{total} tests passed")
        
        if passed == total:
            print("🎉 ALL TESTS PASSED!")
        else:
            print("⚠️ Some tests failed - check details above")
        
        return results

def main():
    """Main function to run the tests"""
    tester = APITester()
    results = tester.run_all_tests()
    
    # Exit with appropriate code
    if all(results.values()):
        sys.exit(0)
    else:
        sys.exit(1)

if __name__ == "__main__":
    main()